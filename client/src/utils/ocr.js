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

const isPdf = (file) => file?.type === "application/pdf";
const isImage = (file) => /^image\/(jpeg|png|webp)$/.test(file?.type || "");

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

const loadPdfjs = () => {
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

const renderPage = async (page) => {
  const viewport = page.getViewport({ scale: 2 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
};

export const extractPdfText = async (file, { onProgress } = {}) => {
  const pdfjs = await loadPdfjs();
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;

  try {
    const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES);
    const parts = [];
    let usedOcr = false;

    for (let number = 1; number <= pageCount; number += 1) {
      const page = await pdf.getPage(number);
      let text = await pageText(page);

      if (text.replace(/\s/g, "").length < MIN_TEXT_CHARS) {
        usedOcr = true;
        const canvas = await renderPage(page);
        text = await recognizeImage(canvas, {
          onProgress: (pct) => onProgress?.(Math.round(((number - 1 + pct / 100) / pageCount) * 100)),
        });
      }

      parts.push(text);
      onProgress?.(Math.round((number / pageCount) * 100));
    }

    return { text: parts.join("\n"), source: usedOcr ? "pdf-ocr" : "pdf-text" };
  } finally {
    await pdf.destroy();
  }
};

// Returns { text, source } where source is "pdf-text", "pdf-ocr" or "image-ocr".
export const extractText = async (file, options = {}) => {
  if (isPdf(file)) return extractPdfText(file, options);
  if (isImage(file)) return { text: await recognizeImage(file, options), source: "image-ocr" };
  throw new Error("Only PDF, JPG, PNG or WEBP files can be read.");
};
