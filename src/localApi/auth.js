// Browser stand-in for backend/src/auth.js (swapped in by vite.config.js in browser mode).
// Same exports, no node:crypto. Tokens keep the JWT shape the frontend reads
// ({ sub, name, email, roles, iat, exp }) but are NOT signed: everything here runs in the
// viewer's own browser, so a signature would protect nothing. Demo use only.
import { HttpError } from "../../backend/src/http.js";

const TOKEN_TTL_SECONDS = 60 * 60 * 24; // 24h, same default as the Node backend

export const storedPassword = (password) => String(password);
export const isOldHashedPassword = (stored) => String(stored ?? "").startsWith("scrypt$");
// The browser database is always seeded with plain-text passwords, so no scrypt branch.
export const verifyPassword = (password, stored) =>
  Boolean(stored) && !isOldHashedPassword(stored) && String(password) === String(stored);

const toBase64Url = (value) => {
  const bytes = new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromBase64Url = (segment) => {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
  const binary = atob(base64);
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
};

export function issueToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url({ alg: "none", typ: "JWT" });
  const payload = toBase64Url({
    sub: user.id, name: user.name, email: user.email, roles: user.roles,
    iat: now, exp: now + TOKEN_TTL_SECONDS,
  });
  return `${header}.${payload}.local`;
}

export function verifyToken(token) {
  const [header, payload, signature] = String(token ?? "").split(".");
  if (!header || !payload || signature !== "local") return null;
  try {
    const claims = JSON.parse(fromBase64Url(payload));
    if (!claims.exp || claims.exp < Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}

// Same rules as the server: user re-read from the database on every request.
export function requireUser(req, db) {
  const match = /^Bearer (.+)$/i.exec(req.headers.authorization ?? "");
  const claims = match && verifyToken(match[1]);
  if (!claims) throw new HttpError(401, "UNAUTHORIZED", "Please sign in again.");
  const user = db.prepare("SELECT id, name, email, is_active FROM users WHERE id = ?").get(claims.sub);
  if (!user || !user.is_active) throw new HttpError(401, "UNAUTHORIZED", "Please sign in again.");
  const roles = db.prepare("SELECT role FROM user_roles WHERE user_id = ? ORDER BY role").all(user.id).map((r) => r.role);
  return { id: user.id, name: user.name, email: user.email, roles };
}
