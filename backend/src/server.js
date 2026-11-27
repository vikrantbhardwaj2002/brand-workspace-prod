// Node entry: serves the API (app.js) with Node's built-in http server and the SQLite file
// (node:sqlite). No npm packages needed. Used for local development and the tests; production
// runs the same app.js on Cloudflare Workers.
//
//   node backend/src/server.js         needs JWT_SECRET (32+ characters)
//   node backend/src/server.js --dev   local only: falls back to a fixed development secret
//   (npm run backend = the --dev form)
import http from "node:http";
import { pathToFileURL } from "node:url";
import { loadConfig, startupProblem } from "./config.js";
import { openDatabase, DEFAULT_DB_PATH } from "./db/index.js";
import { handleRequest } from "./app.js";

export function createServer({ db = openDatabase(), config = loadConfig(process.env), log = console } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const response = await handleRequest(await toFetchRequest(req), { db, config, log });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      log.error?.(error);
      res.writeHead(500).end();
    }
  });
  server.db = db; // the tests read and change rows directly
  return server;
}

// Node's request (IncomingMessage) → a Fetch API Request, which is what app.js takes.
async function toFetchRequest(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    for (const v of [value].flat()) headers.append(name, v);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const hasBody = req.method !== "GET" && req.method !== "HEAD" && chunks.length > 0;
  return new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, {
    method: req.method,
    headers,
    body: hasBody ? Buffer.concat(chunks) : undefined,
  });
}

// Run directly: node backend/src/server.js [--dev]
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const devMode = process.argv.includes("--dev");
  const problem = startupProblem(process.env, { devMode });
  if (problem) {
    console.error(`Not starting: ${problem}`);
    process.exit(1);
  }
  if (devMode && !process.env.JWT_SECRET) console.warn("Using the development JWT secret (--dev). Never use --dev on a shared server.");
  const port = Number(process.env.PORT || 4000);
  const config = loadConfig(process.env);
  createServer({ config }).listen(port, () => {
    console.log(`Brand Workspace API ready on http://localhost:${port}${config.apiPrefix}`);
    console.log(`Database: ${DEFAULT_DB_PATH}`);
  });
}
