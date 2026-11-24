// All settings in one place. Override any of them with an environment variable.
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  port: Number(process.env.PORT || 4000),
  // ":memory:" gives a throw-away database (used by the tests).
  dbPath: process.env.DB_PATH || path.resolve(here, "../data/brand_workspace.db"),
  // Change this in any shared environment. Tokens signed with the default are for local use only.
  jwtSecret: process.env.JWT_SECRET || "local-dev-secret-change-me",
  tokenTtlSeconds: Number(process.env.TOKEN_TTL_SECONDS || 60 * 60 * 24), // 24h
  // Origins allowed to call the API from a browser (comma separated). Vite's proxy makes this unnecessary in dev.
  corsOrigins: (process.env.CORS_ORIGINS || "http://localhost:5173,http://localhost:63341")
    .split(",").map((s) => s.trim()).filter(Boolean),
  apiPrefix: "/api/v1",
};
