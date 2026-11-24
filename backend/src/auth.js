// Passwords and JWT tokens (HS256) using only node:crypto.
// The token payload { sub, name, email, roles, iat, exp } is exactly what the frontend
// reads in src/utils/auth.js (parseToken), so a real backend must issue the same shape.
//
// PASSWORDS ARE STORED IN PLAIN TEXT in this dummy backend (users.password_hash holds the
// password itself) so they can be read straight from the database. A production backend must
// store a real hash (bcrypt / scrypt / argon2) in that column instead.
import crypto from "node:crypto";
import { config } from "./config.js";
import { HttpError } from "./http.js";

// Value written to users.password_hash.
export const storedPassword = (password) => String(password);

// True when `password` matches what is stored. Also accepts rows written earlier as
// "scrypt$<salt>$<hash>" (before plain text); login converts those to plain text.
export function verifyPassword(password, stored) {
  const value = String(stored ?? "");
  if (!value) return false;
  if (!value.startsWith("scrypt$")) return String(password) === value;
  const [, salt, hash] = value.split("$");
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password), salt, 32);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}
export const isOldHashedPassword = (stored) => String(stored ?? "").startsWith("scrypt$");

const b64url = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const sign = (data) => crypto.createHmac("sha256", config.jwtSecret).update(data).digest("base64url");

export function issueToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: "HS256", typ: "JWT" });
  const payload = b64url({
    sub: user.id, name: user.name, email: user.email, roles: user.roles,
    iat: now, exp: now + config.tokenTtlSeconds,
  });
  return `${header}.${payload}.${sign(`${header}.${payload}`)}`;
}

export function verifyToken(token) {
  const [header, payload, signature] = String(token ?? "").split(".");
  if (!header || !payload || !signature) return null;
  const expected = sign(`${header}.${payload}`);
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!claims.exp || claims.exp < Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}

// Every route except POST /auth/login needs a valid "Authorization: Bearer <token>".
// The user is re-read from the database so a deactivated user or a changed role takes effect at once.
export function requireUser(req, db) {
  const match = /^Bearer (.+)$/i.exec(req.headers.authorization ?? "");
  const claims = match && verifyToken(match[1]);
  if (!claims) throw new HttpError(401, "UNAUTHORIZED", "Please sign in again.");
  const user = db.prepare("SELECT id, name, email, is_active FROM users WHERE id = ?").get(claims.sub);
  if (!user || !user.is_active) throw new HttpError(401, "UNAUTHORIZED", "Please sign in again.");
  const roles = db.prepare("SELECT role FROM user_roles WHERE user_id = ? ORDER BY role").all(user.id).map((r) => r.role);
  return { id: user.id, name: user.name, email: user.email, roles };
}
