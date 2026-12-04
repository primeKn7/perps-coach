import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The repo lives on a Windows drive mounted in WSL, where file events are not delivered: poll instead.
  server: { watch: { usePolling: true, interval: 300 } },
});
