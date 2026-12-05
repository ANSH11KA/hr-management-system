import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import { fileURLToPath } from "url";

// Reusable Multer setup for private uploads.
// Files go to server/private_uploads/<subdir>/ under a random UUID name and are
// only ever served through authenticated controllers (resolveUploadPath).
//
// The older employeeUpload.js / policyUpload.js predate this factory and can
// move onto it later; new upload endpoints should use it.

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const UPLOAD_ROOT = path.resolve(__dirname, "../../private_uploads");

// Same limits as every other upload in the app.
export const DEFAULT_ALLOWED_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export const DEFAULT_MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const EXTENSIONS = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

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

  const directory = path.join(UPLOAD_ROOT, subdir);
  fs.mkdirSync(directory, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, directory),
    // Extension comes from the validated MIME type, never the client's name.
    filename: (req, file, cb) =>
      cb(null, `${crypto.randomUUID()}${EXTENSIONS[file.mimetype] || ""}`),
  });

  const fileFilter = (req, file, cb) => {
    if (!allowedTypes.includes(file.mimetype)) return cb(badRequest(typeError));
    cb(null, true);
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: maxFileSize, files: maxFiles },
  });
};

// Absolute path of a stored file, or null if the name would escape the folder.
export const resolveUploadPath = (subdir, storedName) => {
  if (!storedName || storedName !== path.basename(storedName)) return null;

  const directory = path.join(UPLOAD_ROOT, subdir);
  const filePath = path.resolve(directory, storedName);
  return filePath.startsWith(directory + path.sep) ? filePath : null;
};

// Best-effort removal of an uploaded file (e.g. when the request fails later).
export const removeUploadedFile = async (file) => {
  if (!file?.path) return;
  try {
    await fs.promises.unlink(file.path);
  } catch {
    // Already gone; nothing to do.
  }
};
