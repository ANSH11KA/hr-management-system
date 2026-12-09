// Second dev server for the UI redesign preview (port 5174), next to the
// normal one on 5173. The browser calls /api on 5174 and Vite forwards it
// to the API on :5000 without the browser's Origin header, so the API's
// CORS allow-list (5173 only) needs no change and :5000 no restart.
// Start (from client/):  VITE_API_URL=/api npx vite --config vite.preview.config.js
// Development only: `npm run build` keeps using vite.config.js.
import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config.js";

export default mergeConfig(
  base,
  defineConfig({
    server: {
      port: 5174,
      strictPort: true,
      proxy: {
        "/api": {
          target: "http://localhost:5000",
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
          },
        },
      },
    },
  })
);
