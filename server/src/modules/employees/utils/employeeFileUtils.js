import { cleanText } from "./employeeUtils.js";
import {
  EMPLOYEE_AREA,
  removeStoredFile,
  removeUploadedFiles,
} from "../../../shared/storage/fileStore.js";

// Employee photos and documents live in the file store's "employees" area
// (shared/storage/fileStore.js).

export const getUploadedFile = (files, fieldName) =>
  files?.[fieldName]?.[0] || null;

export const getUploadedDocuments = files =>
  files?.documents || [];

// Files this request stored, when it fails later.
export const cleanupUploadedFiles = async files => removeUploadedFiles(files);

export const removePrivateFile = async filename => removeStoredFile(EMPLOYEE_AREA, filename);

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
