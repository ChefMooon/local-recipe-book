import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { swPrecache } from "./vite-plugins/sw-precache.mts";

export default defineConfig({
  root: "src/renderer",
  server: { port: 5318 },
  resolve: {
    alias: {
      "@renderer": resolve("src/renderer"),
      "@": resolve("src/renderer"),
      "@shared": resolve("src/shared"),
    },
  },
  plugins: [react(), swPrecache()],
  build: {
    outDir: resolve("out/web"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve("src/renderer/index.html"),
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) {
            return;
          }

          if (id.includes("node_modules/recharts")) {
            return "charts";
          }
        },
      },
    },
  },
});
