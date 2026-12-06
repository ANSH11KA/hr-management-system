// Browser-side text extraction for uploaded documents.
//
//   PDF:   read the PDF's own text layer with pdfjs first. Only if a page
//          has (almost) no text, i.e. it is a scan, render it and run
//          Tesseract on the image.
//   Image: Tesseract.
//
// Both libraries are loaded on demand so they stay out of the main bundle.

const MIN_TEXT_CHARS = 40; // below this, treat the PDF page as a scan
const MAX_PDF_PAGES = 5;

export const isPdf = (file) => file?.type === "application/pdf";
export const isImage = (file) => /^image\/(jpeg|png|webp)$/.test(file?.type || "");

// Runs Tesseract on an image, canvas or File. onProgress receives 0-100.
export const recognizeImage = async (image, { onProgress } = {}) => {
  const { createWorker } = await import("tesseract.js");

  const worker = await createWorker("eng", 1, {
    logger: (message) => {
      if (message.status === "recognizing text") {
        onProgress?.(Math.round(message.progress * 100));
      }
    },
  });

  try {
    const result = await worker.recognize(image);
    return result.data.text || "";
  } finally {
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
// assets/pdf.worker.min-<hash>.mjs (about 1.2 MB). Checked in the built
// app: served with status 200 and text/javascript.
export const loadPdfjs = () => {
  pdfjsPromise ||= Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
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
const MAX_CANVAS_SIDE = 5000;

export const renderScale = (width, height) =>
  Math.min(OCR_DPI / 72, MAX_CANVAS_SIDE / Math.max(width, height, 1));

export const renderPage = async (page) => {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: renderScale(base.width, base.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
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
  { onProgress, pdfjs, renderPage: render = renderPage, recognize = recognizeImage } = {}
) => {
  const lib = pdfjs || (await loadPdfjs());
  const loadingTask = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });

  try {
    const pdf = await loadingTask.promise;
    const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES);
    const parts = [];
    let ocrPages = 0;

    for (let number = 1; number <= pageCount; number += 1) {
      const page = await pdf.getPage(number);
      try {
        let text = await pageText(page);

        if (text.replace(/\s/g, "").length < MIN_TEXT_CHARS) {
          ocrPages += 1;
          const image = await render(page);
          text = await recognize(image, {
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

// Returns { text, source, pages, totalPages, ocrPages, durationMs }:
//   source      "pdf-text", "pdf-ocr" (at least one page needed Tesseract)
//               or "image-ocr"
//   pages       pages read (a PDF is read up to MAX_PDF_PAGES)
//   ocrPages    pages that went through Tesseract
export const extractText = async (file, options = {}) => {
  const started = performance.now();
  let result;
  if (isPdf(file)) result = await extractPdfText(file, options);
  else if (isImage(file)) {
    result = { text: await recognizeImage(file, options), source: "image-ocr", pages: 1, totalPages: 1, ocrPages: 1 };
  } else throw new Error("Only PDF, JPG, PNG or WEBP files can be read.");
  return { ...result, durationMs: Math.round(performance.now() - started) };
};
