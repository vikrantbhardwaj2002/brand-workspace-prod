import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The repository root (one level up). Browser mode imports ../backend/, and the dev server only
// serves files inside the folders listed in server.fs.allow.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default defineConfig({
  // Served under https://<username>.github.io/brand-workspace/ on GitHub Pages.
  // In dev this is effectively "/", so `npm run dev` is unaffected.
  base: "/brand-workspace/",
  plugins: [react(), tailwindcss()],
  server: {
    fs: { allow: [repoRoot] },
    // The app calls /api/v1/... (src/utils/apiConfig.js). In dev, forward /api to the
    // backend started with `npm run backend`, so the browser needs no CORS.
    proxy: { "/api": "http://localhost:4000" },
  },
  // sql.js ships as CommonJS; let Vite pre-bundle it for dev.
  optimizeDeps: { include: ["sql.js"] },
});
