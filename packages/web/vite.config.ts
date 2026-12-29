import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4173,
    // Forward API and WebSocket traffic to the local mechflow server.
    // The Host header is passed on unchanged, because the server only answers
    // browser requests whose Origin matches it.
    // Overridable via MECHFLOW_SERVER_URL (defaults to the server's :3000).
    proxy: {
      "/api": {
        target: process.env.MECHFLOW_SERVER_URL ?? "http://127.0.0.1:3000",
      },
      "/ws": {
        target: process.env.MECHFLOW_SERVER_URL ?? "http://127.0.0.1:3000",
        ws: true,
      },
    },
  },
});
