import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// The shell (Electron, via `scripts/electron-dev.mjs`) is pointed at
// this dev server, so the port is fixed and failures must be loud rather than
// silently falling back to another port the shell isn't pointed at.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      // The sidecar and the shell have their own toolchains; watching them
      // from Vite only produces spurious frontend reloads.
      ignored: ["**/electron/**", "**/dist-electron/**", "**/sidecar/**", "**/docs/**"],
    },
  },
  build: {
    target: "es2022",
    sourcemap: true,
    // Vite's 500 kB default is for chunks downloaded over a network. The app loads
    // them from app.asar on the same disk, so the limit only flags real growth: the
    // main chunk (React, three.js, the app) is ~2.4 MB and the lazily loaded PDF
    // renderer ~1.2 MB.
    chunkSizeWarningLimit: 3000,
  },
});
