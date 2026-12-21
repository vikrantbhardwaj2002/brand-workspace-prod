// Cloudflare Workers entry (production). Runs the same API as Node (app.js) against Cloudflare D1.
//
// Settings come from `env`: DB (the D1 binding) and CORS_ORIGINS / TOKEN_TTL_SECONDS from
// wrangler.toml; JWT_SECRET is a secret (npx wrangler secret put JWT_SECRET), never in a file.
import { handleRequest } from "./app.js";
import { loadConfig, startupProblem } from "./config.js";
import { fromD1 } from "./db/database.js";
import { jsonResponse } from "./http.js";

export default {
  async fetch(request, env, ctx) {
    // A Worker has no start-up step that could refuse to run, so the check happens per request.
    const problem = startupProblem(env, { devMode: false });
    if (problem) {
      console.error(`Not serving: ${problem}`);
      return jsonResponse(500, { error: { code: "SERVER_MISCONFIGURED", message: "The server is not set up correctly." } });
    }
    // ctx.waitUntil keeps background work (e.g. an email) running after the answer has been sent.
    return handleRequest(request, { db: fromD1(env.DB), config: loadConfig(env), background: (work) => ctx.waitUntil(work) });
  },
};
