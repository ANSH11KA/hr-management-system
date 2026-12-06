// Finds and reads a QR code in an uploaded image or PDF, in the browser.
// zxing is loaded only when this runs (Aadhaar upload), not with the page.
//
// Tries the whole image, then crops of each corner region at 2x (the
// Aadhaar QR is small on a full-page scan, usually in a corner), then a
// grayscale, higher-contrast copy. Returns the QR text, or "" if none.

import { isImage, isPdf, loadPdfjs, renderPage } from "../../../utils/ocr";

const loadZxing = async () => {
  const [{ BrowserQRCodeReader }, { DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
  const hints = new Map([[DecodeHintType.TRY_HARDER, true]]);
  return new BrowserQRCodeReader(hints);
};

const canvasFromImage = async (file) => {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return canvas;
};

// First pages of a PDF, rendered at OCR resolution.
const canvasesFromPdf = async (file, maxPages = 2) => {
  const lib = await loadPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise;
    const canvases = [];
    for (let number = 1; number <= Math.min(pdf.numPages, maxPages); number += 1) {
      const page = await pdf.getPage(number);
      canvases.push(await renderPage(page));
      page.cleanup?.();
    }
    return canvases;
  } finally {
    task.destroy?.();
  }
};

const crop = (source, x, y, width, height, scale = 2) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = false;
  context.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
};

const highContrast = (source) => {
  const canvas = crop(source, 0, 0, source.width, source.height, 1);
  const context = canvas.getContext("2d");
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const value = gray > 140 ? 255 : 0;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return canvas;
};

// The whole canvas, its halves and quadrants (with overlap), then a
// high-contrast copy.
const attempts = function* (canvas) {
  yield canvas;
  const { width, height } = canvas;
  const w = width * 0.6;
  const h = height * 0.6;
  for (const [x, y] of [
    [width - w, 0],
    [width - w, height - h],
    [0, height - h],
    [0, 0],
  ]) {
    yield crop(canvas, x, y, w, h);
  }
  yield highContrast(canvas);
};

export const scanQrFromFile = async (file) => {
  let canvases;
  if (isPdf(file)) canvases = await canvasesFromPdf(file);
  else if (isImage(file)) canvases = [await canvasFromImage(file)];
  else return "";

  const reader = await loadZxing();
  for (const canvas of canvases) {
    for (const candidate of attempts(canvas)) {
      try {
        const result = reader.decodeFromCanvas(candidate);
        const text = result?.getText?.();
        if (text) return text;
      } catch {
        // no QR in this attempt
      }
    }
  }
  return "";
};
