// An in-memory file store with the same methods as the real adapters
// (shared/storage/fileStore.js), for tests.
import { Readable } from "node:stream";

export const createMemoryFileStore = () => {
  const files = new Map();
  const key = (area, name) => `${area}/${name}`;
  return {
    driver: "memory",
    files,
    put(area, name, content) {
      files.set(key(area, name), Buffer.from(content));
    },
    async save(area, name, source) {
      const chunks = [];
      for await (const chunk of source) chunks.push(Buffer.from(chunk));
      const data = Buffer.concat(chunks);
      files.set(key(area, name), data);
      return { size: data.length };
    },
    async open(area, name) {
      const data = files.get(key(area, name));
      return data ? { stream: Readable.from([data]), size: data.length } : null;
    },
    async exists(area, name) {
      return files.has(key(area, name));
    },
    async remove(area, name) {
      return files.delete(key(area, name));
    },
    async usage() {
      let bytes = 0;
      for (const data of files.values()) bytes += data.length;
      return { bytes, files: files.size };
    },
    async *list() {
      for (const [k, data] of files) {
        const [area, name] = k.split("/");
        yield { area, name, size: data.length };
      }
    },
  };
};
