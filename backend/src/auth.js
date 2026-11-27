// Sign-in tokens: JWT (HS256) made with Web Crypto (crypto.subtle), which Node, browsers and
// Cloudflare Workers all have. The payload { sub, name, email, roles, iat, exp } is exactly what the
// frontend reads in frontend/src/utils/auth.js (parseToken), so a real backend must issue the same shape.
// Passwords are in passwords.js.
import { HttpError } from "./http.js";
import { toBase64Url, fromBase64Url, bytesToText } from "./base64.js";

const encoder = new TextEncoder();
const hmacKeys = new Map(); // secret → CryptoKey (imported once)

function hmacKey(secret) {
  if (!hmacKeys.has(secret)) {
    hmacKeys.set(secret, crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]));
  }
  return hmacKeys.get(secret);
}

export async function issueToken(user, config) {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = toBase64Url(JSON.stringify({
    sub: user.id, name: user.name, email: user.email, roles: user.roles,
    iat: now, exp: now + config.tokenTtlSeconds,
  }));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(config.jwtSecret), encoder.encode(`${header}.${payload}`));
  return `${header}.${payload}.${toBase64Url(new Uint8Array(signature))}`;
}

// The claims of a correctly signed, unexpired token; null for anything else.
// crypto.subtle.verify compares the signature in constant time.
export async function verifyToken(token, config) {
  const [header, payload, signature] = String(token ?? "").split(".");
  if (!header || !payload || !signature) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(config.jwtSecret),
      fromBase64Url(signature), encoder.encode(`${header}.${payload}`));
    if (!valid) return null;
    const claims = JSON.parse(bytesToText(fromBase64Url(payload)));
    if (!claims.exp || claims.exp < Date.now() / 1000) return null;
    return claims;
  } catch {
    return null; // not base64url / not JSON
  }
}

// Every route except POST /auth/login and GET /health needs "Authorization: Bearer <token>".
// The user is re-read from the database so a deactivated user or a changed role takes effect at once.
export async function requireUser(authorization, db, config) {
  const match = /^Bearer (.+)$/i.exec(authorization ?? "");
  const claims = match && (await verifyToken(match[1], config));
  if (!claims) throw new HttpError(401, "UNAUTHORIZED", "Please sign in again.");
  const user = await db.get("SELECT id, name, email, is_active FROM users WHERE id = ?", claims.sub);
  if (!user || !user.is_active) throw new HttpError(401, "UNAUTHORIZED", "Please sign in again.");
  const roles = (await db.all("SELECT role FROM user_roles WHERE user_id = ? ORDER BY role", user.id)).map((r) => r.role);
  return { id: user.id, name: user.name, email: user.email, roles };
}
