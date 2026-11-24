// Brand Workspace dummy backend: Node's built-in http server + SQLite (node:sqlite).
// No npm packages needed. Start with:  npm run backend   (from the project root)
import http from "node:http";
import { pathToFileURL } from "node:url";
import { config } from "./config.js";
import { openDatabase } from "./db/index.js";
import { requireUser } from "./auth.js";
import { HttpError, isCreated, readJson, sendJson } from "./http.js";
import { buildRoutes, PUBLIC_ROUTES } from "./routes.js";

export function createServer({ db = openDatabase(), log = console } = {}) {
  const router = buildRoutes();

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const cors = origin && config.corsOrigins.includes(origin)
      ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" }
      : {};
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Max-Age": "600" });
      return res.end();
    }

    try {
      const url = new URL(req.url, "http://localhost");
      if (!url.pathname.startsWith(config.apiPrefix)) throw new HttpError(404, "NOT_FOUND", "Not found.");
      const path = url.pathname.slice(config.apiPrefix.length) || "/";
      const match = router.match(req.method, path);
      if (match === "METHOD_NOT_ALLOWED") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
      if (!match) throw new HttpError(404, "NOT_FOUND", "Not found.");

      const isPublic = [...PUBLIC_ROUTES].some((route) => {
        const [method, pattern] = route.split(" ");
        return method === req.method && pattern === path.replace(/\/$/, "");
      });
      const me = isPublic ? null : requireUser(req, db);
      const body = req.method === "GET" ? {} : await readJson(req);

      const result = await match.handler({ db, params: match.params, query: url.searchParams, body, me });
      if (isCreated(result)) sendJson(res, 201, result.body, cors);
      else sendJson(res, 200, result, cors);
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message } }, cors);
      } else {
        log.error?.(error);
        sendJson(res, 500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong on the server." } }, cors);
      }
    }
  });
  server.db = db;
  return server;
}

// Run directly: node backend/src/server.js
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const server = createServer();
  server.listen(config.port, () => {
    console.log(`Brand Workspace API ready on http://localhost:${config.port}${config.apiPrefix}`);
    console.log(`Database: ${config.dbPath}`);
  });
}
