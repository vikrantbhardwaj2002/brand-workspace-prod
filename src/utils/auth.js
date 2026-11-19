// Dummy authentication API for the prototype.
//
// Today this fakes a login and issues a fake JWT-shaped token. When the real
// backend is ready, replace the body of `login` with a fetch/axios call that
// posts the credentials and returns the server-issued JWT, e.g.:
//
//   const res = await fetch("/api/auth/login", { method: "POST", ... });
//   const { token, user } = await res.json();
//
// Everything else (token storage, header, guard) stays the same.

const TOKEN_KEY = "brand-workspace-token";
const USER_KEY = "brand-workspace-user";

// Demo credentials accepted by the dummy API. Remove once the backend is live.
const DEMO_CREDENTIALS = { email: "admin@yesmadam.com", password: "admin123" };

const encode = (value) => {
  try {
    return btoa(unescape(encodeURIComponent(JSON.stringify(value))));
  } catch {
    return "";
  }
};

const decode = (segment) => {
  try {
    return JSON.parse(decodeURIComponent(escape(atob(segment))));
  } catch {
    return null;
  }
};

// Build a fake, JWT-shaped token (header.payload.signature) so the shape
// matches what a real server will return later.
function makeFakeJwt(user) {
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({
    sub: user.id,
    name: user.name,
    email: user.email,
    roles: user.roles,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24, // 24h
  });
  return `${header}.${payload}.dummy-signature`;
}

// Read the user object out of a JWT payload (works for the fake token above
// and for a real JWT the same way).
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

// Dummy login. Resolves with { token, user } on success, rejects on bad creds.
export async function login({ email, password }) {
  // Simulate network latency so the UI loading state is visible.
  await new Promise((resolve) => setTimeout(resolve, 400));

  const matches =
    String(email).trim().toLowerCase() === DEMO_CREDENTIALS.email &&
    String(password) === DEMO_CREDENTIALS.password;

  if (!matches) {
    throw new Error("Invalid email or password.");
  }

  const user = {
    id: "demo-user",
    name: "Workspace Admin",
    email: DEMO_CREDENTIALS.email,
    roles: ["influencer", "influencer_lead", "admin"],
  };
  const token = makeFakeJwt(user);

  try {
    window.localStorage.setItem(TOKEN_KEY, token);
    window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // Storage is optional in this prototype.
  }

  return { token, user };
}

export function logout() {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}

export const DEMO_LOGIN = DEMO_CREDENTIALS;
