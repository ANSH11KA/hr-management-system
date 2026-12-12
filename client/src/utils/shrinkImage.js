// Images are made smaller in the browser before upload, so they take little
// of the file storage: profile photos to 512 px (about 30 to 120 KB),
// photos of documents to 2000 px. Saved as JPEG; PDFs are never changed.

export const PHOTO_MAX_SIDE = 512;
export const PHOTO_QUALITY = 0.85;
// A photo already this small, and within the size, is sent as it is.
export const PHOTO_KEEP_BYTES = 200 * 1024;
// A photo may be picked up to this size: it is made smaller before upload.
export const PHOTO_PICK_MAX_BYTES = 20 * 1024 * 1024;

// Width and height that fit within maxSide, keeping the shape (never larger).
export const fitWithin = (width, height, maxSide = PHOTO_MAX_SIDE) => {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
};

export const jpegName = (name) => `${String(name || "photo").replace(/\.[^.]+$/, "") || "photo"}.jpg`;

// Photos of documents (ID cards, cheques, certificates) are made smaller too:
// longest side at most 2000 px, JPEG. PDFs are never changed. A document
// image already within 2000 px and 1 MB is sent as it is. The readers (OCR)
// enlarge every image to about 2500 px anyway.
export const DOCUMENT_MAX_SIDE = 2000;
export const DOCUMENT_QUALITY = 0.88;
export const DOCUMENT_KEEP_BYTES = 1024 * 1024;

// Returns a smaller JPEG File, or the original when it is already small, not
// an image, or the browser can't read it (the server then checks it as before).
export async function shrinkImage(file, { maxSide, quality, keepBytes }) {
  if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || typeof createImageBitmap !== "function") return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  try {
    if (Math.max(bitmap.width, bitmap.height) <= maxSide && file.size <= keepBytes) return file;
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff"; // transparent PNG areas become white, not black
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: Date.now() });
  } finally {
    bitmap.close?.();
  }
}

export const shrinkPhoto = (file) => shrinkImage(file, { maxSide: PHOTO_MAX_SIDE, quality: PHOTO_QUALITY, keepBytes: PHOTO_KEEP_BYTES });

export const shrinkDocumentImage = (file) =>
  shrinkImage(file, { maxSide: DOCUMENT_MAX_SIDE, quality: DOCUMENT_QUALITY, keepBytes: DOCUMENT_KEEP_BYTES });

// Several files; PDFs and anything else pass through unchanged.
export const shrinkDocumentImages = (files) => Promise.all(Array.from(files || []).map((file) => shrinkDocumentImage(file)));
