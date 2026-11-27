// In-browser backend ("browser mode": npm run dev:browser / build:browser / deploy).
// localFetch() takes the same (url, options) as fetch() and answers the request inside the page by
// running the real backend (backend/src/app.js: routes, services, sign-in) against an SQLite
// database kept in this browser. Same paths, JSON and errors as the server, so api.js and auth.js
// read the answer exactly as they read the server's.
//
// Data lives only in this browser: nobody else sees it. resetLocalData() goes back to the sample data.
import { handleRequest } from "../../../backend/src/app.js";
import { loadConfig } from "../../../backend/src/config.js";
import { jsonResponse } from "../../../backend/src/http.js";
import { openDatabase, saveDatabase, deleteSavedDatabase } from "./db.js";

const API_PREFIX = "/api/v1";
// Tokens are signed with the public development secret. Everything here runs in the viewer's own
// browser, so no secret could be kept anyway; demo use only.
const config = loadConfig({});
const log = { error: (error) => console.error("[local API]", error) };

export async function localFetch(input, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  try {
    // The app may be served under a base path (/brand-workspace/api/v1/...): keep only /api/v1/...
    const url = new URL(String(input), "http://local");
    const prefixAt = url.pathname.indexOf(API_PREFIX);
    const path = prefixAt === -1 ? url.pathname : url.pathname.slice(prefixAt);
    const request = new Request(`http://local${path}${url.search}`, {
      method,
      headers: options.headers,
      body: method === "GET" || method === "HEAD" ? undefined : options.body,
    });

    const db = await openDatabase();
    try {
      return await handleRequest(request, { db, config, log });
    } finally {
      // Login also writes (failed-attempt count, re-encoding older passwords), so save after every non-GET request.
      if (method !== "GET") await saveDatabase(db);
    }
  } catch (error) {
    log.error(error);
    return jsonResponse(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong in the in-browser backend." } });
  }
}

// Forget everything saved in this browser; the next page load starts from the sample data.
export async function resetLocalData() {
  await deleteSavedDatabase();
}
