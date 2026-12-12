import multer from "multer";

import { createUploadStorage } from "../shared/storage/uploadStorage.js";

// Reusable Multer setup for private uploads.
// Files are streamed into the file store (shared/storage/fileStore.js: the
// database in production, server/private_uploads in development) under a
// random UUID name, and are only ever served through authenticated
// controllers (sendStoredFile). The storage budget applies to every upload.

export { removeUploadedFile } from "../shared/storage/fileStore.js";

// Same limits as every other upload in the app.
export const DEFAULT_ALLOWED_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export const DEFAULT_MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

export const createUpload = ({
  subdir,
  allowedTypes = DEFAULT_ALLOWED_TYPES,
  maxFileSize = DEFAULT_MAX_FILE_SIZE,
  maxFiles = 1,
  typeError = "Only JPG, PNG, WEBP and PDF files are allowed.",
}) => {
  if (!subdir || !/^[a-z0-9-]+$/.test(subdir)) {
    throw new Error("createUpload: subdir must be a simple folder name.");
  }

  const fileFilter = (req, file, cb) => {
    if (!allowedTypes.includes(file.mimetype)) return cb(badRequest(typeError));
    cb(null, true);
  };

  return multer({
    storage: createUploadStorage({ area: subdir }),
    fileFilter,
    limits: { fileSize: maxFileSize, files: maxFiles },
  });
};
