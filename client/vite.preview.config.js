// Second dev server for the UI redesign preview (port 5174), next to the
// normal one on 5173. The browser calls /api on 5174 and Vite forwards it
// to the API on :5000 without the browser's Origin header, so the API's
// CORS allow-list (5173 only) needs no change and :5000 no restart.
//
// Start (from client/, any shell; no env variable on the command line):
//   npx vite --config vite.preview.config.js
// Development only: `npm run build` keeps using vite.config.js.
import process from "node:process";
import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config.js";

// The client's API base for this preview, set here rather than on the
// command line: Git Bash rewrites "/api" in an env variable to a Windows
// path ("C:/Program Files/Git/api"). Vite reads the config before it
// loads env, so this value wins over client/.env and the shell.
process.env.VITE_API_URL = "/api";

// Another preview next to the usual one: PREVIEW_PORT=5175 PREVIEW_API=http://localhost:5002
const port = Number(process.env.PREVIEW_PORT) || 5174;
const target = process.env.PREVIEW_API || "http://localhost:5000";

export default mergeConfig(
  base,
  defineConfig({
    server: {
      port,
      strictPort: true,
      proxy: {
        "/api": {
          target,
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
          },
        },
      },
    },
  })
);
