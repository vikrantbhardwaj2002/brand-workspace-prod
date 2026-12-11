// Cloudflare Pages Function: serves the API at the site's own address (https://ym-brand.pages.dev/api/...).
//
// Why: Cloudflare answers ym-brand.pages.dev from a data centre near the user (Delhi for India), but
// the API's own *.workers.dev address was answered from Paris, so every API call went India → Paris →
// back. Forwarding here keeps the browser on the nearby site address, and the hand-over to the API
// Worker happens inside Cloudflare (a service binding, `API` in frontend/wrangler.toml), not over the
// internet. Same address as the site also means the browser sends no CORS preflight requests.
//
// Nothing is changed on the way: the same method, path (/api/v1/...), headers (including the sign-in
// token) and body reach the API Worker (backend/src/worker.js), and its response comes back as is.
// Local development does not use this file: `npm run dev` forwards /api to the local backend (vite.config.js).
export async function onRequest({ request, env }) {
  if (!env.API) {
    return Response.json(
      { error: { code: "SERVER_MISCONFIGURED", message: "The server is not set up correctly." } },
      { status: 500 },
    );
  }
  return env.API.fetch(request);
}
