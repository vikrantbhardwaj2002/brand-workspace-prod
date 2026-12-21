// The whole API as one function: a Fetch API Request in, a Response out.
// The same function runs in every place the backend runs:
//   • Node (server.js)            local `npm run backend` and the tests
//   • the browser (src/localApi)  browser mode
//   • Cloudflare Workers          production (worker entry added in Part C)
// It handles CORS, finds the route, checks the sign-in token and turns errors into
// { "error": { "code", "message" } }.
import { tokenClaims, userFromClaims, loadUser, sameUser } from "./auth.js";
import { HttpError, isCreated, jsonResponse, readJson } from "./http.js";
import { buildRoutes, PUBLIC_ROUTES } from "./routes.js";

const router = buildRoutes();

// db: the async database (db/database.js); config: loadConfig(env) from config.js.
// background(promise): runs work that the answer does not wait for (an email). On Cloudflare it is
// ctx.waitUntil (worker.js), so the work is not cut off when the answer is sent; in Node and the
// browser the promise simply keeps running. Its errors are logged, never sent to the user.
export async function handleRequest(request, { db, config, log = console, background: keepRunning }) {
  const background = (work) => {
    const safe = Promise.resolve(work).catch((error) => log.error?.(error));
    if (keepRunning) keepRunning(safe);
  };
  const origin = request.headers.get("Origin");
  const cors = origin && config.corsOrigins.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" }
    : {};
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { ...cors, "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Max-Age": "600" },
    });
  }

  try {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(config.apiPrefix)) throw new HttpError(404, "NOT_FOUND", "Not found.");
    const path = url.pathname.slice(config.apiPrefix.length) || "/";
    const match = router.match(request.method, path);
    if (match === "METHOD_NOT_ALLOWED") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
    if (!match) throw new HttpError(404, "NOT_FOUND", "Not found.");

    const isPublic = PUBLIC_ROUTES.has(`${request.method} ${path.replace(/\/$/, "")}`);
    const isRead = request.method === "GET";
    const run = (me, body = {}) => match.handler({ db, config, params: match.params, query: url.searchParams, body, me, request, background });

    let result;
    if (isPublic) {
      result = await run(null, isRead ? {} : await readJson(request));
    } else {
      const claims = await tokenClaims(request.headers.get("Authorization"), config);
      if (isRead) {
        // A read starts at once with the user from the token, while the database check of that user
        // runs alongside it: one database wait instead of two in a row. Nothing is sent back until
        // the check has passed, and if the user changed since sign-in (name, email or roles) the
        // read is run again with the database user. GET routes only read, so an early start is safe.
        const fromToken = userFromClaims(claims);
        const [checked, early] = await Promise.allSettled([loadUser(claims, db), run(fromToken)]);
        if (checked.status === "rejected") throw checked.reason;
        if (!sameUser(checked.value, fromToken)) result = await run(checked.value);
        else if (early.status === "rejected") throw early.reason;
        else result = early.value;
      } else {
        // Writes wait for the database check before they start.
        const me = await loadUser(claims, db);
        result = await run(me, await readJson(request));
      }
    }
    return isCreated(result) ? jsonResponse(201, result.body, cors) : jsonResponse(200, result, cors);
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonResponse(error.status, { error: { code: error.code, message: error.message } }, cors);
    }
    log.error?.(error);
    return jsonResponse(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong on the server." } }, cors);
  }
}
