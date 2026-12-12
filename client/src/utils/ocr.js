// Browser-side text extraction for uploaded documents.
//
//   PDF:   read the PDF's own text layer with pdfjs first. Only if a page
//          has (almost) no text, i.e. it is a scan, render it and run
//          Tesseract on the image.
//   Image: enlarged if small, made greyscale, then Tesseract.
//
// Both libraries are loaded on demand so they stay out of the main bundle.
// The Tesseract worker, engine and English data are served from our own
// site (public/ocr/, copied from node_modules by scripts/copyOcrAssets.mjs),
// never from a CDN. The pdf.js worker is bundled by Vite.

const MIN_TEXT_CHARS = 40; // below this, treat the PDF page as a scan
const MAX_PDF_PAGES = 5;
export const OCR_TIME_LIMIT_MS = 60_000;

export const isPdf = (file) => file?.type === "application/pdf";
export const isImage = (file) => /^image\/(jpeg|png|webp)$/.test(file?.type || "");

// One line of advice under every upload control that reads documents.
export const OCR_ADVICE = "A flat, sharp scan or the original PDF reads best; phone photos often fail.";

// kind: "load"     the reader (Tesseract or pdf.js) couldn't be loaded
//       "timeout"  reading took longer than OCR_TIME_LIMIT_MS
//       "empty"    the file was read but no text came out
//       "type"     not a PDF or image
//       "failed"   anything else (a damaged file, ...)
export class OcrError extends Error {
  constructor(kind, message, cause) {
    super(message || kind);
    this.name = "OcrError";
    this.kind = kind;
    if (cause) this.cause = cause;
  }
}

export const OCR_MESSAGES = Object.freeze({
  load: "The document reader couldn't load. Check your connection and try again, or type the values by hand.",
  timeout: "Reading took longer than a minute and was stopped. Try again, or type the values by hand.",
  empty: "No text could be read from this file. A flat, sharp scan or the original PDF reads best. Try another file, or type the values by hand.",
  type: "Only PDF, JPG, PNG or WEBP files can be read.",
  failed: "This file couldn't be read. Try again, or type the values by hand.",
});

export const ocrErrorMessage = (error) => OCR_MESSAGES[error?.kind] || OCR_MESSAGES.failed;

// Where the reader files are, by installed version (set in vite.config.js
// from the packages; absent in Node tests).
/* global __OCR_ASSETS__ */
const assetDirs = () => (typeof __OCR_ASSETS__ === "undefined" ? null : __OCR_ASSETS__);

export const ocrAssetUrls = (dirs = assetDirs(), base = import.meta.env?.BASE_URL || "/", origin = globalThis.location?.href) => {
  if (!dirs) return {};
  const at = (path) => (origin ? new URL(`${base}ocr/${path}`, origin).href : `${base}ocr/${path}`);
  return {
    workerPath: at(`${dirs.worker}/worker.min.js`),
    corePath: at(`${dirs.core}/`),
    langPath: at(dirs.lang),
  };
};

// Images are enlarged so the longer side is about TARGET_LONG_SIDE pixels
// (roughly 300 DPI for an ID card or half page; images carry no reliable
// DPI), at most MAX_UPSCALE times, and never past MAX_CANVAS_SIDE.
const TARGET_LONG_SIDE = 2500;
const MAX_UPSCALE = 3;
const MAX_CANVAS_SIDE = 5000;

export const imageScale = (width, height) => {
  const longSide = Math.max(width, height, 1);
  const up = Math.min(TARGET_LONG_SIDE / longSide, MAX_UPSCALE);
  return Math.min(Math.max(up, 1), MAX_CANVAS_SIDE / longSide);
};

// In place: luminance (Rec. 601) into R, G and B.
export const toGreyscale = (pixels) => {
  for (let i = 0; i < pixels.length; i += 4) {
    const y = Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
    pixels[i] = y;
    pixels[i + 1] = y;
    pixels[i + 2] = y;
  }
  return pixels;
};

const greyCanvas = (canvas) => {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const data = context.getImageData(0, 0, canvas.width, canvas.height);
  toGreyscale(data.data);
  context.putImageData(data, 0, 0);
  return canvas;
};

// An uploaded image, enlarged if small and made greyscale, as a canvas.
export const prepareImage = async (file) => {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = imageScale(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return greyCanvas(canvas);
  } finally {
    bitmap.close?.();
  }
};

// Runs Tesseract on an image, canvas or File.
//   onProgress(0-100) while recognising; onStatus("loading" | "reading").
//   job (from extractText): { workers: Set, cancelled() } so a time limit
//   can stop it.
export const recognizeImage = async (image, { onProgress, onStatus, job } = {}) => {
  let worker;
  try {
    onStatus?.("loading");
    const { createWorker } = await import("tesseract.js");
    if (job?.cancelled()) throw new OcrError("timeout");
    worker = await createWorker("eng", 1, {
      ...ocrAssetUrls(),
      logger: (message) => {
        if (message.status === "recognizing text") {
          onStatus?.("reading");
          onProgress?.(Math.round(message.progress * 100));
        }
      },
    });
  } catch (error) {
    if (error instanceof OcrError) throw error;
    throw new OcrError("load", "The OCR reader couldn't be loaded.", error);
  }

  job?.workers.add(worker);
  try {
    if (job?.cancelled()) throw new OcrError("timeout");
    onStatus?.("reading");
    const result = await worker.recognize(image);
    return result.data.text || "";
  } finally {
    job?.workers.delete(worker);
    try {
      await worker.terminate();
    } catch (error) {
      console.error("OCR worker cleanup error:", error);
    }
  }
};

let pdfjsPromise = null;

// The `?url` import builds to a ~65-byte chunk that only exports the
// worker's URL; the worker itself is the separate
// assets/pdf.worker.min-<hash>.mjs (about 1.2 MB), served from our site.
export const loadPdfjs = () => {
  pdfjsPromise ||= Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ])
    .then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })
    .catch((error) => {
      pdfjsPromise = null; // let a retry load it again
      throw new OcrError("load", "The PDF reader couldn't be loaded.", error);
    });

  return pdfjsPromise;
};

const pageText = async (page) => {
  const content = await page.getTextContent();
  return content.items
    .map((item) => (item.str || "") + (item.hasEOL ? "\n" : " "))
    .join("")
    .replace(/[ \t]+/g, " ");
};

// Scanned pages are rendered at 300 DPI for Tesseract (PDF units are
// 1/72 inch), capped so a huge page can't exhaust canvas memory.
export const OCR_DPI = 300;

export const renderScale = (width, height) =>
  Math.min(OCR_DPI / 72, MAX_CANVAS_SIDE / Math.max(width, height, 1));

export const renderPage = async (page) => {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: renderScale(base.width, base.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return greyCanvas(canvas);
};

// Runs a pdf.js cleanup call if it exists, never throwing: a failed
// cleanup must not throw away text that was already read.
const safely = async (target, method, ...args) => {
  try {
    if (typeof target?.[method] === "function") await target[method](...args);
  } catch (error) {
    console.warn(`pdf.js ${method}() failed:`, error);
  }
};

// pdf.js 6 (pdfjs-dist 6.5): getDocument() returns a PDFDocumentLoadingTask
// ({ promise, destroy() }); the PDFDocumentProxy it resolves to has no
// destroy(), so the document is released through the loading task.
// Per page: getViewport(), getTextContent() -> { items: [{ str, hasEOL }] },
// render({ canvas, viewport }).promise and cleanup().
//
// options (tests): pdfjs (the module), renderPage(page) -> image,
// recognize(image, { onProgress }) -> text.
export const extractPdfText = async (
  file,
  { onProgress, onStatus, job, pdfjs, renderPage: render = renderPage, recognize = recognizeImage } = {}
) => {
  const lib = pdfjs || (await loadPdfjs());
  const loadingTask = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });

  try {
    let pdf;
    try {
      pdf = await loadingTask.promise;
    } catch (error) {
      throw new OcrError("failed", "The PDF couldn't be opened.", error);
    }
    const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES);
    const parts = [];
    let ocrPages = 0;

    for (let number = 1; number <= pageCount; number += 1) {
      if (job?.cancelled()) throw new OcrError("timeout");
      const page = await pdf.getPage(number);
      try {
        let text = await pageText(page);

        if (text.replace(/\s/g, "").length < MIN_TEXT_CHARS) {
          ocrPages += 1;
          const image = await render(page);
          text = await recognize(image, {
            onStatus,
            job,
            onProgress: (pct) => onProgress?.(Math.round(((number - 1 + pct / 100) / pageCount) * 100)),
          });
        }

        parts.push(text);
      } finally {
        await safely(page, "cleanup");
      }
      onProgress?.(Math.round((number / pageCount) * 100));
    }

    return {
      text: parts.join("\n"),
      source: ocrPages ? "pdf-ocr" : "pdf-text",
      pages: pageCount,
      totalPages: pdf.numPages,
      ocrPages,
    };
  } finally {
    await safely(loadingTask, "destroy");
  }
};

// Text with at least two letters or digits in a row counts as read.
export const hasReadableText = (text) => /[A-Za-z0-9]{2}/.test(String(text || ""));

// Returns { text, source, pages, totalPages, ocrPages, durationMs }:
//   source      "pdf-text", "pdf-ocr" (at least one page needed Tesseract)
//               or "image-ocr"
//   pages       pages read (a PDF is read up to MAX_PDF_PAGES)
//   ocrPages    pages that went through Tesseract
// Throws OcrError (see kind above); stops after options.timeLimitMs
// (default 60 s), ending any Tesseract worker still running.
export const extractText = async (file, { timeLimitMs = OCR_TIME_LIMIT_MS, prepare = prepareImage, ...options } = {}) => {
  const started = performance.now();
  if (!isPdf(file) && !isImage(file)) throw new OcrError("type", OCR_MESSAGES.type);

  let timedOut = false;
  const job = { workers: new Set(), cancelled: () => timedOut };
  const read = async () => {
    if (isPdf(file)) return extractPdfText(file, { ...options, job });
    let image;
    try {
      image = await prepare(file);
    } catch (error) {
      throw new OcrError("failed", "The image couldn't be opened.", error);
    }
    const recognize = options.recognize || recognizeImage;
    const text = await recognize(image, { ...options, job });
    return { text, source: "image-ocr", pages: 1, totalPages: 1, ocrPages: 1 };
  };

  let timer;
  const limit = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      for (const worker of job.workers) worker.terminate?.().catch?.(() => {});
      reject(new OcrError("timeout", "Reading took too long."));
    }, timeLimitMs);
  });

  try {
    const reading = read();
    reading.catch(() => {}); // after a timeout its own failure doesn't matter
    const result = await Promise.race([reading, limit]);
    if (!hasReadableText(result.text)) throw new OcrError("empty", "No text was found.");
    return { ...result, durationMs: Math.round(performance.now() - started) };
  } catch (error) {
    if (timedOut) throw new OcrError("timeout", "Reading took too long.", error);
    if (error instanceof OcrError) throw error;
    throw new OcrError("failed", error?.message, error);
  } finally {
    clearTimeout(timer);
  }
};
