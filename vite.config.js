import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  // Served under https://<username>.github.io/brand-workspace/ on GitHub Pages.
  // In dev this is effectively "/", so `npm run dev` is unaffected.
  base: "/brand-workspace/",
  plugins: [react(), tailwindcss()],
});
