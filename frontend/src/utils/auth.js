// Authentication: POST {API}/auth/login → { token, user } from the backend.
// The token is a JWT whose payload is { sub, name, email, roles, exp }; the app reads the
// signed-in user from it. Token storage, header and route guard all live here.
import { API_BASE_URL, apiFetch } from "./apiConfig.js";

export const SERVER_UNREACHABLE = "Cannot reach the server. Check your connection and that the API is running (locally: npm run backend).";

const TOKEN_KEY = "brand-workspace-token";
const USER_KEY = "brand-workspace-user";

// Sample admin account created by the backend seed (backend/src/db/seed.js), shown as a hint on
// the sign-in page. Remove the hint (Login.jsx) before going to production.
// Shown on the sign-in page in browser (demo) mode only, where it is the sample data's admin.
export const DEMO_LOGIN = { email: "admin@yesmadam.com", password: "admin123" };

const decode = (segment) => {
  try {
    // JWTs use base64url ("-", "_", no padding); atob needs standard base64.
    const base64 = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
    return JSON.parse(decodeURIComponent(escape(atob(base64))));
  } catch {
    return null;
  }
};

// Read the user object out of the JWT payload. The server checks the signature on every
// request; an invalid token gets a 401, which signs the user out (see api.js).
export function parseToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  const payload = decode(parts[1]);
  if (!payload) return null;
  if (payload.exp && Date.now() / 1000 > payload.exp) return null; // expired
  return {
    id: payload.sub,
    name: payload.name,
    email: payload.email,
    roles: payload.roles || [],
  };
}

// Users whose only role is perf_team may open just the Editing & Go-Live page.
// Someone with perf_team plus any other role keeps full access.
export const PERF_ONLY_HOME = "/editing-go-live";

export function isPerfOnly(user) {
  const roles = user?.roles || [];
  return roles.length === 1 && roles[0] === "perf_team";
}

export function getToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser() {
  const token = getToken();
  if (!token) return null;
  // Prefer decoding the token so an expired token logs the user out.
  const fromToken = parseToken(token);
  if (fromToken) return fromToken;
  // Token is present but invalid or expired — purge it from storage so no
  // stale credentials are left behind.
  logout();
  return null;
}

export function isAuthenticated() {
  // Goes through getStoredUser so an expired token is cleared here too.
  return Boolean(getStoredUser());
}

function storeSession(token, user) {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
    window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // Storage can be blocked (private mode); the session then lasts until refresh.
  }
}

// Resolves with { token, user } on success, rejects with the server's message otherwise.
export async function login({ email, password }) {
  let response;
  try {
    response = await apiFetch(`${API_BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new Error(SERVER_UNREACHABLE);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.token) {
    if (data?.error?.message) throw new Error(data.error.message);
    // No JSON answer (e.g. the dev proxy's 500 when the backend is stopped) — not a password problem.
    if (!data || response.status >= 500) throw new Error(SERVER_UNREACHABLE);
    throw new Error("Invalid email or password.");
  }
  storeSession(data.token, data.user);
  return { token: data.token, user: data.user };
}

export function logout() {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}

