// Files kept in the app's own MongoDB with GridFS (collections
// uploads.files and uploads.chunks, 255 KB chunks). Used in production, so
// files survive deploys and restarts and are in every database backup.
//
// Each file is stored once, under "<area>/<name>"; names are random UUIDs.
// Reads and writes are streamed: a whole file is never held in memory.
import mongoose from "mongoose";
import { pipeline } from "node:stream/promises";

export const BUCKET_NAME = "uploads";

const SAFE_AREA = /^[a-z0-9-]+$/;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

const keyOf = (area, name) => {
  if (!SAFE_AREA.test(String(area || "")) || !SAFE_NAME.test(String(name || "")) || name.includes("..")) return null;
  return `${area}/${name}`;
};

export const createDatabaseFileStore = ({ connection = mongoose.connection } = {}) => {
  let bucket = null;
  const getBucket = () => {
    if (!connection.db) throw new Error("The database is not connected.");
    if (!bucket) bucket = new mongoose.mongo.GridFSBucket(connection.db, { bucketName: BUCKET_NAME });
    return bucket;
  };
  const filesCollection = () => connection.db.collection(`${BUCKET_NAME}.files`);
  const findFile = (key) => filesCollection().findOne({ filename: key }, { sort: { uploadDate: -1 } });

  return {
    driver: "database",

    async save(area, name, source, { contentType } = {}) {
      const key = keyOf(area, name);
      if (!key) throw new Error("Unsafe file name.");
      const upload = getBucket().openUploadStream(key, { metadata: { area, contentType: contentType || null } });
      try {
        await pipeline(source, upload);
      } catch (error) {
        // abort() drops the chunks already written.
        await upload.abort().catch(() => {});
        throw error;
      }
      return { size: upload.length ?? upload.gridFSFile?.length ?? 0 };
    },

    async open(area, name) {
      const key = keyOf(area, name);
      if (!key) return null;
      const file = await findFile(key);
      if (!file) return null;
      return { stream: getBucket().openDownloadStream(file._id), size: file.length };
    },

    async exists(area, name) {
      const key = keyOf(area, name);
      if (!key) return false;
      return Boolean(await filesCollection().countDocuments({ filename: key }, { limit: 1 }));
    },

    async remove(area, name) {
      const key = keyOf(area, name);
      if (!key) return false;
      const ids = await filesCollection().find({ filename: key }, { projection: { _id: 1 } }).toArray();
      for (const { _id } of ids) {
        await getBucket().delete(_id).catch((error) => {
          if (!/not found/i.test(error.message)) throw error;
        });
      }
      return ids.length > 0;
    },

    // Bytes of file content (chunk overhead adds well under 1%).
    async usage() {
      const [row] = await filesCollection()
        .aggregate([{ $group: { _id: null, bytes: { $sum: "$length" }, files: { $sum: 1 } } }])
        .toArray();
      return { bytes: row?.bytes || 0, files: row?.files || 0 };
    },

    async *list() {
      const cursor = filesCollection().find({}, { projection: { filename: 1, length: 1 } });
      for await (const file of cursor) {
        const [area, ...rest] = String(file.filename).split("/");
        yield { area, name: rest.join("/"), size: file.length };
      }
    },
  };
};
