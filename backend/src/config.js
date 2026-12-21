// All settings in one place, read from environment variables: process.env in Node, the Worker's
// `env` on Cloudflare. No Node-only imports, so every runtime can use this file.
// Node-only settings (PORT, DB_PATH) are read in server.js and db/index.js.

// Fallback for local use only. Anyone can read it here, so tokens signed with it prove nothing.
export const DEV_JWT_SECRET = "local-dev-secret-change-me";

export function loadConfig(env = {}) {
  return {
    // Signs the sign-in tokens. Required (32+ random characters) everywhere shared, see startupProblem.
    jwtSecret: env.JWT_SECRET || DEV_JWT_SECRET,
    tokenTtlSeconds: Number(env.TOKEN_TTL_SECONDS || 60 * 60 * 24), // 24h
    // Origins allowed to call the API from a browser (comma separated). Vite's proxy makes this unnecessary in dev.
    corsOrigins: (env.CORS_ORIGINS || "http://localhost:5173,http://localhost:63341")
      .split(",").map((s) => s.trim()).filter(Boolean),
    apiPrefix: "/api/v1",
    // Email through Gmail (services/mail.js). Missing values = nothing is sent ("not sent"), nothing breaks.
    // GMAIL_* are secrets (npx wrangler secret put …); MAIL_FROM / MAIL_FROM_NAME / SITE_URL are in wrangler.toml.
    mail: {
      clientId: env.GMAIL_CLIENT_ID || "",
      clientSecret: env.GMAIL_CLIENT_SECRET || "",
      refreshToken: env.GMAIL_REFRESH_TOKEN || "",
      from: (env.MAIL_FROM || "").trim(),
      fromName: (env.MAIL_FROM_NAME || "Brand Workspace").trim(),
      // Links in emails point here. Default: the first allowed frontend address.
      siteUrl: (env.SITE_URL || (env.CORS_ORIGINS || "http://localhost:5173").split(",")[0]).trim().replace(/\/+$/, ""),
    },
  };
}

// Why the server must not start (null = fine).
// Without JWT_SECRET anyone could sign their own tokens with the public default, so the default is
// allowed only in dev mode (npm run backend passes --dev). `npm start` (used by hosts) has no --dev.
export function startupProblem(env, { devMode }) {
  const secret = env.JWT_SECRET;
  if (!secret) {
    return devMode ? null : "JWT_SECRET is not set. Set it to 32+ random characters, or start with --dev for local use only.";
  }
  if (secret.length < 32) return "JWT_SECRET is too short. Use 32+ random characters.";
  return null;
}
