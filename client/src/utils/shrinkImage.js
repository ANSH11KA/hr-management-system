// Profile photos are made smaller in the browser before upload: the longest
// side becomes at most 512 px and the photo is saved as JPEG (about 30 to
// 120 KB), so photos take little of the file storage.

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

// Returns a smaller JPEG File, or the original when it is already small or
// the browser can't read it (the server then checks it as before).
export async function shrinkPhoto(file, { maxSide = PHOTO_MAX_SIDE, quality = PHOTO_QUALITY } = {}) {
  if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || typeof createImageBitmap !== "function") return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  try {
    if (Math.max(bitmap.width, bitmap.height) <= maxSide && file.size <= PHOTO_KEEP_BYTES) return file;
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
