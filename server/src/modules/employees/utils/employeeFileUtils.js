import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import { cleanText } from "./employeeUtils.js";
import { logger } from "../../../shared/utils/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PRIVATE_UPLOAD_DIR = path.resolve(
  __dirname,
  "../../../../private_uploads"
);

fs.mkdirSync(PRIVATE_UPLOAD_DIR, { recursive: true });

export const getUploadedFile = (files, fieldName) =>
  files?.[fieldName]?.[0] || null;

export const getUploadedDocuments = files =>
  files?.documents || [];

export const cleanupUploadedFiles = async files => {
  const uploaded = Object.values(files || {}).flat();

  await Promise.all(
    uploaded.map(async file => {
      if (!file?.path) return;

      try {
        await fs.promises.unlink(file.path);
      } catch (error) {
        if (error.code !== "ENOENT") {
          logger.error("Could not remove uploaded file", { error: error });
        }
      }
    })
  );
};

export const removePrivateFile = async filename => {
  if (!filename) return;

  const safeFilename = path.basename(filename);

  const filePath = path.resolve(
    PRIVATE_UPLOAD_DIR,
    safeFilename
  );

  if (!filePath.startsWith(PRIVATE_UPLOAD_DIR + path.sep)) {
    return;
  }

  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      logger.error("Could not remove private file", { error: error });
    }
  }
};

export const uploadedFileMetadata = file => ({
  filename: file.filename,
  originalName: file.originalname,
  mimeType: file.mimetype,
});

export const uploadedDocumentMetadata = (file, documentType) => ({
  documentType: cleanText(documentType) || "Other",
  originalName: file.originalname,
  filename: file.filename,
  mimeType: file.mimetype,
  size: file.size,
});

export const rejectWithCleanup = async (
  req,
  res,
  status,
  message
) => {
  await cleanupUploadedFiles(req.files);

  return res.status(status).json({ message });
};
