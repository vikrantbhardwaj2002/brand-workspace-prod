// The whole API as one function: a Fetch API Request in, a Response out.
// The same function runs in every place the backend runs:
//   • Node (server.js)            local `npm run backend` and the tests
//   • the browser (src/localApi)  browser mode
//   • Cloudflare Workers          production (worker entry added in Part C)
// It handles CORS, finds the route, checks the sign-in token and turns errors into
// { "error": { "code", "message" } }.
import { requireUser } from "./auth.js";
import { HttpError, isCreated, jsonResponse, readJson } from "./http.js";
import { buildRoutes, PUBLIC_ROUTES } from "./routes.js";

const router = buildRoutes();

// db: the async database (db/database.js); config: loadConfig(env) from config.js.
export async function handleRequest(request, { db, config, log = console }) {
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
    const me = isPublic ? null : await requireUser(request.headers.get("Authorization"), db, config);
    const body = request.method === "GET" ? {} : await readJson(request);

    const result = await match.handler({ db, config, params: match.params, query: url.searchParams, body, me, request });
    return isCreated(result) ? jsonResponse(201, result.body, cors) : jsonResponse(200, result, cors);
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonResponse(error.status, { error: { code: error.code, message: error.message } }, cors);
    }
    log.error?.(error);
    return jsonResponse(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong on the server." } }, cors);
  }
}
