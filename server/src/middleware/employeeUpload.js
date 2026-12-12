
import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Stores files in: server/private_uploads
const uploadDir = path.resolve(__dirname, "../../private_uploads");

fs.mkdirSync(uploadDir, { recursive: true });

const EXTENSIONS = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf" };

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },

  // Extension from the checked MIME type, never the client's file name
  // (as uploadFactory.js does; security review part 2, S9).
  filename: (req, file, cb) => {
    cb(null, `${crypto.randomUUID()}${EXTENSIONS[file.mimetype] || ""}`);
  },
});

const allowedTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

const fileFilter = (req, file, cb) => {
  if (!allowedTypes.includes(file.mimetype)) {
    return cb(
      Object.assign(new Error("Only JPG, PNG, WEBP and PDF files are allowed."), { statusCode: 400 })
    );
  }

  if (
    file.fieldname === "profilePicture" &&
    !["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)
  ) {
    return cb(Object.assign(new Error("Profile picture must be an image."), { statusCode: 400 }));
  }

  cb(null, true);
};

export const employeeUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB per file
    files: 26, // 1 profile picture + 25 documents (joining documents, certificates, experience letters)
  },
}).fields([
  { name: "profilePicture", maxCount: 1 },
  { name: "documents", maxCount: 25 },
]);
