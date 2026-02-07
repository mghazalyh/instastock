import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: path.resolve(__dirname, "preview"),
  server: getServerConfig(),
  preview: getServerConfig(),
  build: {
    outDir: path.resolve(__dirname, "dist/preview"),
    emptyOutDir: true,
  },
});

function getServerConfig() {
  return {
    host: "0.0.0.0",
    port: 4173,
    strictPort: true,
    cors: true,
    fs: {
      strict: false,
      allow: [path.resolve(__dirname, "preview"), path.resolve(__dirname, "extension")],
    },
    proxy: {
      "/v7": {
        target: "https://query1.finance.yahoo.com",
        changeOrigin: true,
        secure: true,
      },
    },
  };
}
