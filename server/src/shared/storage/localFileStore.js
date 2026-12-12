// Files on this server's own disk, under server/private_uploads. For
// development and tests: on Render the disk is wiped on every restart.
//
// Employee files sit directly in private_uploads (as they always have);
// every other area has its own folder.
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

export const UPLOAD_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../private_uploads");

export const EMPLOYEE_AREA = "employees";

const SAFE_AREA = /^[a-z0-9-]+$/;
const isSafeName = (name) => typeof name === "string" && name !== "" && name === path.basename(name) && !name.startsWith(".");

const walkFiles = async function* (directory) {
  let entries;
  try {
    entries = await fs.promises.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  for (const entry of entries) {
    if (entry.isFile() && !entry.name.startsWith(".")) yield path.join(directory, entry.name);
  }
};

export const createLocalFileStore = ({ root = UPLOAD_ROOT } = {}) => {
  const areaDir = (area) => {
    if (!SAFE_AREA.test(String(area || ""))) throw new Error(`Unknown file area "${area}".`);
    return area === EMPLOYEE_AREA ? root : path.join(root, area);
  };
  // Absolute path, or null when the name would leave the area's folder.
  const pathOf = (area, name) => {
    if (!isSafeName(name)) return null;
    const directory = areaDir(area);
    const full = path.resolve(directory, name);
    return full.startsWith(directory + path.sep) ? full : null;
  };

  const listAreas = async () => {
    const areas = [EMPLOYEE_AREA];
    try {
      for (const entry of await fs.promises.readdir(root, { withFileTypes: true })) {
        if (entry.isDirectory() && SAFE_AREA.test(entry.name) && entry.name !== EMPLOYEE_AREA) areas.push(entry.name);
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    return areas;
  };

  return {
    driver: "local",

    async save(area, name, source) {
      const full = pathOf(area, name);
      if (!full) throw new Error("Unsafe file name.");
      await fs.promises.mkdir(path.dirname(full), { recursive: true });
      try {
        await pipeline(source, fs.createWriteStream(full, { flags: "wx" }));
      } catch (error) {
        await fs.promises.unlink(full).catch(() => {});
        throw error;
      }
      return { size: (await fs.promises.stat(full)).size };
    },

    // { stream, size } or null when the file isn't there.
    async open(area, name) {
      const full = pathOf(area, name);
      if (!full) return null;
      try {
        const stat = await fs.promises.stat(full);
        if (!stat.isFile()) return null;
        return { stream: fs.createReadStream(full), size: stat.size };
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },

    async exists(area, name) {
      const full = pathOf(area, name);
      if (!full) return false;
      try {
        return (await fs.promises.stat(full)).isFile();
      } catch {
        return false;
      }
    },

    async remove(area, name) {
      const full = pathOf(area, name);
      if (!full) return false;
      try {
        await fs.promises.unlink(full);
        return true;
      } catch (error) {
        if (error.code === "ENOENT") return false;
        throw error;
      }
    },

    async usage() {
      let bytes = 0;
      let files = 0;
      for await (const file of this.list()) {
        bytes += file.size;
        files += 1;
      }
      return { bytes, files };
    },

    // Every stored file: { area, name, size }.
    async *list() {
      for (const area of await listAreas()) {
        for await (const full of walkFiles(areaDir(area))) {
          const stat = await fs.promises.stat(full).catch(() => null);
          if (stat?.isFile()) yield { area, name: path.basename(full), size: stat.size };
        }
      }
    },
  };
};
