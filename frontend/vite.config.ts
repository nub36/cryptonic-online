import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: [".e2b.app", "5173-i07zyzc0pw5u2z16431b1.e2b.app"],
    port: 5173,
    proxy: {
      "/api": "http://localhost:8081",
      "/ws": {
        target: "ws://localhost:8081",
        ws: true
      }
    }
  },
  build: {
    sourcemap: false
  }
});
