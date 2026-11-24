import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const root = path.dirname(fileURLToPath(import.meta.url));

// Browser mode (`--mode browser`) runs the backend's own code inside the page (src/localApi/).
// The backend's two Node-only modules are swapped for browser versions with the same exports;
// everything else (routes, services, schema, sample data) is used as is.
const BROWSER_SWAPS = {
  [path.join(root, "backend/src/auth.js")]: path.join(root, "src/localApi/auth.js"),
  [path.join(root, "backend/src/db/index.js")]: path.join(root, "src/localApi/db.js"),
};

const swapNodeOnlyBackendModules = {
  name: "swap-node-only-backend-modules",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!importer?.startsWith(path.join(root, "backend"))) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return (resolved && BROWSER_SWAPS[resolved.id]) || null;
  },
};

export default defineConfig({
  // Served under https://<username>.github.io/brand-workspace/ on GitHub Pages.
  // In dev this is effectively "/", so `npm run dev` is unaffected.
  base: "/brand-workspace/",
  plugins: [react(), tailwindcss(), swapNodeOnlyBackendModules],
  server: {
    // The app calls /api/v1/... (src/utils/apiConfig.js). In dev, forward /api to the
    // backend started with `npm run backend`, so the browser needs no CORS.
    proxy: { "/api": "http://localhost:4000" },
  },
  // sql.js ships as CommonJS; let Vite pre-bundle it for dev.
  optimizeDeps: { include: ["sql.js"] },
});
