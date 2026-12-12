import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { ocrAssetDirs } from "./scripts/copyOcrAssets.mjs";

// __OCR_ASSETS__: the versioned folders under public/ocr/ (utils/ocr.js).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __OCR_ASSETS__: JSON.stringify(ocrAssetDirs()) },
});