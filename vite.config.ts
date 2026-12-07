import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  // GitHub Pages serves the project under /perps-coach/; local dev stays at /.
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // The repo lives on a Windows drive mounted in WSL, where file events are not delivered: poll instead.
  server: { watch: { usePolling: true, interval: 300 } },
});

