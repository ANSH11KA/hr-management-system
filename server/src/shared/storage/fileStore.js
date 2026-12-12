// The one way the app keeps uploaded files. Every upload, download, delete
// and exists-check goes through getFileStore(), whose adapter FILE_STORAGE
// chooses (storageConfig.js): "local" disk or "database" (GridFS).
//
// Adding a provider later (an S3-style service, a mounted disk) is one more
// adapter with the same six methods, plus src/scripts/copyStoredFiles.js.
//
//   save(area, name, readable, { contentType }) -> { size }
//   open(area, name)   -> { stream, size } | null
//   exists(area, name) -> boolean
//   remove(area, name) -> boolean (false when it was already gone)
//   usage()            -> { bytes, files }
//   list()             -> async iterable of { area, name, size }
import { logger } from "../utils/logger.js";
import { createDatabaseFileStore } from "./databaseFileStore.js";
import { createLocalFileStore } from "./localFileStore.js";
import { storageBudgetBytes, storageDriver, usageSummary } from "./storageConfig.js";

export { EMPLOYEE_AREA, UPLOAD_ROOT } from "./localFileStore.js";

// Shown wherever a record's file would open but the file is gone.
export const FILE_MISSING_MESSAGE = "File missing, please upload again.";

export const createFileStore = (driver) => (driver === "database" ? createDatabaseFileStore() : createLocalFileStore());

let store = null;
let storeDriver = null;

export const getFileStore = () => {
  const driver = storageDriver();
  if (!store || storeDriver !== driver) {
    store = createFileStore(driver);
    storeDriver = driver;
  }
  return store;
};

// Tests: use a given adapter (null goes back to the configured one).
export const setFileStoreForTests = (testStore) => {
  store = testStore;
  storeDriver = testStore ? storageDriver() : null;
};

export const storageUsage = async () => {
  const fileStore = getFileStore();
  const { bytes, files } = await fileStore.usage();
  return { driver: fileStore.driver, files, ...usageSummary(bytes, storageBudgetBytes()) };
};

// Best effort: a failed delete is logged, never shown to the user.
export const removeStoredFile = async (area, name) => {
  if (!area || !name) return false;
  try {
    return await getFileStore().remove(area, name);
  } catch (error) {
    logger.error("Could not remove a stored file", { area, error });
    return false;
  }
};

// A file multer just stored for this request (when the request fails later).
export const removeUploadedFile = async (file) => {
  if (!file?.filename || !file.storageArea) return false;
  return removeStoredFile(file.storageArea, file.filename);
};

export const removeUploadedFiles = async (files) => {
  const list = Array.isArray(files) ? files : Object.values(files || {}).flat();
  await Promise.all(list.map((file) => removeUploadedFile(file)));
};

const quoteName = (name) => String(name || "file").replace(/[\r\n"\\]/g, "_");

// Streams a stored file to the response. When it is gone, answers 404 with
// FILE_MISSING_MESSAGE (the record itself is kept). disposition "inline"
// (open in the browser) or "attachment" (download).
export const sendStoredFile = async (res, { area, name, contentType, downloadName, disposition = "inline" }) => {
  const found = name ? await getFileStore().open(area, name) : null;
  if (!found) return res.status(404).json({ message: FILE_MISSING_MESSAGE, code: "FILE_MISSING" });

  res.setHeader("Content-Type", contentType || "application/octet-stream");
  res.setHeader("Content-Length", String(found.size));
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const safe = quoteName(downloadName);
  res.setHeader(
    "Content-Disposition",
    `${disposition === "attachment" ? "attachment" : "inline"}; filename="${safe.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(safe)}`
  );

  return new Promise((resolve) => {
    found.stream.on("error", (error) => {
      logger.error("Could not read a stored file", { area, error });
      if (!res.headersSent) res.status(500).json({ message: "Server error" });
      else res.destroy(error);
      resolve();
    });
    res.on("close", () => {
      found.stream.destroy();
      resolve();
    });
    found.stream.pipe(res);
  });
};
