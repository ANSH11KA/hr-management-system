// Multer storage engine that streams each upload straight into the file
// store (disk or database) under a random name. Refuses the upload when the
// storage budget is used up, and stops one that would go past it, so files
// can never fill the database. Records the first bytes (file.head) for
// content checks such as "really a PDF".
import crypto from "node:crypto";
import { Transform } from "node:stream";

import { getFileStore, removeStoredFile } from "./fileStore.js";
import { storageBudgetBytes, storageFullMessage } from "./storageConfig.js";

export const EXTENSIONS = Object.freeze({
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
});

const HEAD_BYTES = 16;

const httpError = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });

// fieldLimits: { profilePicture: bytes } for a tighter limit on one field.
export const createUploadStorage = ({ area, fieldLimits = {}, fieldLimitMessages = {} }) => ({
  _handleFile(req, file, cb) {
    const run = async () => {
      const store = getFileStore();
      const budget = storageBudgetBytes();
      const { bytes: used } = await store.usage();
      if (used >= budget) throw httpError(413, storageFullMessage(used, budget), "STORAGE_FULL");

      const name = `${crypto.randomUUID()}${EXTENSIONS[file.mimetype] || ""}`;
      const fieldLimit = fieldLimits[file.fieldname];
      let size = 0;
      let head = Buffer.alloc(0);
      const counter = new Transform({
        transform(chunk, _encoding, done) {
          size += chunk.length;
          if (head.length < HEAD_BYTES) head = Buffer.concat([head, chunk.subarray(0, HEAD_BYTES - head.length)]);
          if (fieldLimit && size > fieldLimit) {
            return done(httpError(400, fieldLimitMessages[file.fieldname] || "The file is too large.", "FIELD_TOO_LARGE"));
          }
          if (used + size > budget) return done(httpError(413, storageFullMessage(used, budget), "STORAGE_FULL"));
          done(null, chunk);
        },
      });

      try {
        await store.save(area, name, file.stream.pipe(counter), { contentType: file.mimetype });
      } catch (error) {
        file.stream.unpipe(counter);
        file.stream.resume(); // let the rest of the request drain
        await removeStoredFile(area, name);
        throw error;
      }
      return { filename: name, size, storageArea: area, head };
    };
    run().then((info) => cb(null, info), (error) => cb(error));
  },

  _removeFile(req, file, cb) {
    removeStoredFile(file.storageArea || area, file.filename).then(() => cb(null), () => cb(null));
  },
});
