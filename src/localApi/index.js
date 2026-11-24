// In-browser backend ("browser mode": npm run dev:browser / build:browser / deploy).
// localFetch() takes the same (url, options) as fetch() and answers the request inside the page,
// running the real backend code (backend/src/routes.js + services) against an SQLite database
// kept in this browser. Same paths, JSON and errors as backend/src/server.js, so api.js and
// auth.js read the answer exactly as they read the server's.
//
// Data lives only in this browser: nobody else sees it. resetLocalData() goes back to the sample data.
import { HttpError, isCreated } from "../../backend/src/http.js";
import { buildRoutes, PUBLIC_ROUTES } from "../../backend/src/routes.js";
import { requireUser } from "./auth.js";
import { openDatabase, saveDatabase, deleteSavedDatabase } from "./db.js";

const API_PREFIX = "/api/v1";
const router = buildRoutes();

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

const parseBody = (body) => {
  if (body === undefined || body === null || body === "") return {};
  try {
    const parsed = typeof body === "string" ? JSON.parse(body) : body;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new HttpError(400, "BAD_REQUEST", "Request body must be a JSON object.");
  }
};

export async function localFetch(input, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const headers = Object.fromEntries(Object.entries(options.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  try {
    const db = await openDatabase();
    const url = new URL(String(input), "http://local");
    const prefixAt = url.pathname.indexOf(API_PREFIX);
    if (prefixAt === -1) throw new HttpError(404, "NOT_FOUND", "Not found.");
    const path = url.pathname.slice(prefixAt + API_PREFIX.length) || "/";

    const match = router.match(method, path);
    if (match === "METHOD_NOT_ALLOWED") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
    if (!match) throw new HttpError(404, "NOT_FOUND", "Not found.");

    const isPublic = PUBLIC_ROUTES.has(`${method} ${path.replace(/\/$/, "")}`);
    const me = isPublic ? null : requireUser({ headers }, db);
    const body = method === "GET" ? {} : parseBody(options.body);

    try {
      const result = await match.handler({ db, params: match.params, query: url.searchParams, body, me });
      return isCreated(result) ? json(201, result.body) : json(200, result);
    } finally {
      // Login also writes (old-password conversion), so save after every non-GET request.
      if (method !== "GET") await saveDatabase(db);
    }
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: { code: error.code, message: error.message } });
    console.error("[local API]", error);
    return json(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong in the in-browser backend." } });
  }
}

// Forget everything saved in this browser; the next page load starts from the sample data.
export async function resetLocalData() {
  await deleteSavedDatabase();
}
