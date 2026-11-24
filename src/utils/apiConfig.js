// Where the API lives. Set VITE_API_BASE_URL at build time for a deployed backend,
// e.g. VITE_API_BASE_URL=https://api.example.com/api/v1 npm run deploy:server
// Default "/api/v1": in dev, Vite forwards /api to the backend on port 4000 (see vite.config.js).
const fromVite = typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_API_BASE_URL : undefined;
const fromNode = typeof process !== "undefined" ? process.env?.VITE_API_BASE_URL : undefined; // scripts / tests

export const API_BASE_URL = String(fromVite || fromNode || "/api/v1").replace(/\/+$/, "");

// Browser mode (vite --mode browser: npm run dev:browser / build:browser / deploy): no server.
// The backend code runs inside the page with its database in this browser (src/localApi/).
// In every other build this is false and the in-browser backend is left out of the bundle.
export const BROWSER_MODE = typeof import.meta !== "undefined" && import.meta.env?.MODE === "browser";

// fetch() for API calls: the network normally, the in-browser backend in browser mode.
export function apiFetch(url, options) {
  if (BROWSER_MODE) return import("../localApi/index.js").then((localApi) => localApi.localFetch(url, options));
  return fetch(url, options);
}

// Browser mode only: delete this browser's saved data and reload with fresh sample data.
export async function resetLocalData() {
  if (!BROWSER_MODE) return;
  const localApi = await import("../localApi/index.js");
  await localApi.resetLocalData();
}
