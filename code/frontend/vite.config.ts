import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const backend = process.env.BACKEND_URL ?? "http://localhost:7860";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { "/auth": backend, "/admin/": backend, "/api": backend, "/start": backend, "/sessions": backend },
  },
});
