// Mirrors the server's upload limits (middleware/employeeUpload.js):
// JPG, PNG, WEBP or PDF, up to 5 MB per file.

export const UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

export const UPLOAD_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf";

export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const IMAGE_ACCEPT = ".jpg,.jpeg,.png,.webp";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const UPLOAD_LIMITS_TEXT = "JPG, PNG, WEBP or PDF · up to 5 MB";

export const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// Returns an error message, or null when the file is acceptable.
export const validateUploadFile = (
  file,
  { mimeTypes = UPLOAD_MIME_TYPES, maxBytes = MAX_UPLOAD_BYTES } = {}
) => {
  if (!mimeTypes.includes(file.type)) {
    const allowed = mimeTypes.includes("application/pdf") ? "JPG, PNG, WEBP or PDF files" : "JPG, PNG or WEBP images";
    return `${file.name}: only ${allowed} are allowed.`;
  }

  if (file.size > maxBytes) {
    return `${file.name} is ${formatBytes(file.size)}; the limit is ${formatBytes(maxBytes)}.`;
  }

  return null;
};
