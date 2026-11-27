// Tiny HTTP helpers: a router with "/campaigns/:id" style paths, JSON in/out and one error format.
//
// Every error response looks like:  { "error": { "code": "NOT_FOUND", "message": "Campaign not found." } }
// The frontend (frontend/src/utils/api.js) shows error.message in the red toast.

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// A handler returns its data (sent as 200) or created(data) (sent as 201).
const CREATED = Symbol("created");
export const created = (body) => ({ [CREATED]: true, body });
export const isCreated = (result) => Boolean(result && result[CREATED]);

export const badRequest = (message) => new HttpError(400, "BAD_REQUEST", message);
export const notFound = (message) => new HttpError(404, "NOT_FOUND", message);
export const forbidden = (message) => new HttpError(403, "FORBIDDEN", message);
export const conflict = (message) => new HttpError(409, "CONFLICT", message);

export function createRouter() {
  const routes = [];
  const add = (method) => (pattern, handler) => {
    const keys = [];
    const regex = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, key) => { keys.push(key); return "([^/]+)"; })}/?$`);
    routes.push({ method, regex, keys, handler });
  };
  return {
    get: add("GET"), post: add("POST"), patch: add("PATCH"),
    match(method, pathname) {
      for (const route of routes) {
        if (route.method !== method) continue;
        const m = route.regex.exec(pathname);
        if (m) return { handler: route.handler, params: Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
      }
      return routes.some((r) => r.regex.test(pathname)) ? "METHOD_NOT_ALLOWED" : null;
    },
  };
}

const MAX_BODY_BYTES = 1_000_000;

// The JSON object in a Fetch API Request body ({} when empty).
export async function readJson(request) {
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY_BYTES) throw tooLarge();
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) throw tooLarge();
  if (!text) return {};
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw badRequest("Request body must be a JSON object.");
  }
}
const tooLarge = () => new HttpError(413, "PAYLOAD_TOO_LARGE", "Request body is too large.");

export const jsonResponse = (status, body, headers = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body),
    { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
