// Copies the OCR reader from the installed packages into public/ocr/, so the
// browser loads it from our own site and never from a CDN (utils/ocr.js).
// Runs before `npm run dev` and `npm run build` (predev / prebuild). The
// folders carry the installed versions, so a package update gives new URLs.
// public/ocr/ is git-ignored: it is rebuilt from node_modules every time.
//
//   tesseract-<v>/        worker.min.js + licences            (tesseract.js)
//   tesseract-core-<v>/   the three LSTM engine builds         (tesseract.js-core)
//   eng-<v>/              eng.traineddata.gz (4.0.0_best_int)  (@tesseract.js-data/eng)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modules = path.join(client, "node_modules");
const out = path.join(client, "public", "ocr");
const pkg = (name) => JSON.parse(fs.readFileSync(path.join(modules, name, "package.json"), "utf8"));

// The engine builds tesseract.js picks for LSTM-only reading (getCore.js):
// relaxed SIMD, SIMD, or neither.
const CORE_FILES = ["tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-lstm.wasm.js"];

export const ocrAssetDirs = () => ({
  worker: `tesseract-${pkg("tesseract.js").version}`,
  core: `tesseract-core-${pkg("tesseract.js-core").version}`,
  lang: `eng-${pkg("@tesseract.js-data/eng").version}`,
});

const copy = (from, toDir, name = path.basename(from)) => {
  fs.mkdirSync(toDir, { recursive: true });
  fs.copyFileSync(from, path.join(toDir, name));
  return fs.statSync(path.join(toDir, name)).size;
};

const run = () => {
  const dirs = ocrAssetDirs();
  fs.rmSync(out, { recursive: true, force: true });
  let bytes = 0;
  const w = path.join(out, dirs.worker);
  bytes += copy(path.join(modules, "tesseract.js/dist/worker.min.js"), w);
  bytes += copy(path.join(modules, "tesseract.js/dist/worker.min.js.LICENSE.txt"), w);
  bytes += copy(path.join(modules, "tesseract.js/LICENSE.md"), w);
  const c = path.join(out, dirs.core);
  for (const file of CORE_FILES) bytes += copy(path.join(modules, "tesseract.js-core", file), c);
  bytes += copy(path.join(modules, "tesseract.js-core/LICENSE"), c);
  const l = path.join(out, dirs.lang);
  bytes += copy(path.join(modules, "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"), l);
  // The data package is MIT (its package.json); the trained data itself is
  // from the Tesseract project's tessdata_best, Apache-2.0.
  bytes += copy(path.join(modules, "tesseract.js-core/LICENSE"), l, "LICENSE-Apache-2.0.txt");
  fs.writeFileSync(
    path.join(l, "NOTICE.txt"),
    "eng.traineddata.gz from the npm package @tesseract.js-data/eng " +
      `${pkg("@tesseract.js-data/eng").version} (licence: MIT), folder 4.0.0_best_int.\n` +
      "The trained data comes from the Tesseract OCR project (tessdata_best), licensed under the Apache License 2.0 (LICENSE-Apache-2.0.txt).\n"
  );
  console.log(`OCR reader copied to public/ocr (${(bytes / 1024 / 1024).toFixed(1)} MB): ${Object.values(dirs).join(", ")}`);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
