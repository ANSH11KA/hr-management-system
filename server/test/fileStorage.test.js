import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough, Readable, Writable } from "node:stream";

import {
  storageBudgetBytes,
  storageConfigProblems,
  storageDriver,
  storageFullMessage,
  usageLevel,
  usageSummary,
} from "../src/shared/storage/storageConfig.js";
import { createLocalFileStore } from "../src/shared/storage/localFileStore.js";
import {
  FILE_MISSING_MESSAGE,
  removeUploadedFile,
  sendStoredFile,
  setFileStoreForTests,
  storageUsage,
} from "../src/shared/storage/fileStore.js";
import { createUploadStorage } from "../src/shared/storage/uploadStorage.js";
import { copyStoredFiles, countMissingFiles, FILE_SOURCES } from "../src/modules/files/services/fileReferences.js";
import { createMemoryFileStore } from "./helpers/memoryFileStore.js";
import { routeSource } from "./helpers/routeSource.js";

const MB = 1024 * 1024;
const saved = { ...process.env };
afterEach(() => {
  process.env.FILE_STORAGE = saved.FILE_STORAGE;
  process.env.FILE_STORAGE_BUDGET_MB = saved.FILE_STORAGE_BUDGET_MB;
  if (saved.FILE_STORAGE === undefined) delete process.env.FILE_STORAGE;
  if (saved.FILE_STORAGE_BUDGET_MB === undefined) delete process.env.FILE_STORAGE_BUDGET_MB;
  setFileStoreForTests(null);
  mock.restoreAll();
});

describe("storage settings", () => {
  test("the database in production, the local disk elsewhere, unless FILE_STORAGE says", () => {
    assert.equal(storageDriver({}), "local");
    assert.equal(storageDriver({ NODE_ENV: "production" }), "database");
    assert.equal(storageDriver({ HRMS_TARGET: "production" }), "database");
    assert.equal(storageDriver({ NODE_ENV: "production", FILE_STORAGE: "local" }), "local");
    assert.equal(storageDriver({ FILE_STORAGE: " Database " }), "database");
    assert.throws(() => storageDriver({ FILE_STORAGE: "s3" }), /FILE_STORAGE must be/);
  });

  test("budget: 250 MB by default; a bad value stops the start", () => {
    assert.equal(storageBudgetBytes({}), 250 * MB);
    assert.equal(storageBudgetBytes({ FILE_STORAGE_BUDGET_MB: "100" }), 100 * MB);
    assert.equal(storageBudgetBytes({ FILE_STORAGE_BUDGET_MB: "0.5" }), MB / 2);
    for (const bad of ["0", "-1", "abc", "1e9"]) assert.throws(() => storageBudgetBytes({ FILE_STORAGE_BUDGET_MB: bad }), /FILE_STORAGE_BUDGET_MB/);
    assert.deepEqual(storageConfigProblems({}), []);
    assert.equal(storageConfigProblems({ FILE_STORAGE: "x", FILE_STORAGE_BUDGET_MB: "x" }).length, 2);
  });

  test("warn from 70%, full at 100%; plain message", () => {
    assert.equal(usageLevel(69 * MB, 100 * MB), "ok");
    assert.equal(usageLevel(70 * MB, 100 * MB), "warn");
    assert.equal(usageLevel(100 * MB, 100 * MB), "full");
    const summary = usageSummary(175 * MB, 250 * MB);
    assert.equal(summary.percent, 70);
    assert.equal(summary.level, "warn");
    assert.equal(summary.text, "175 MB of 250 MB used");
    assert.match(storageFullMessage(250 * MB, 250 * MB), /File storage is full \(250 MB of 250 MB used\)\. Nothing was uploaded\./);
    assert.match(storageFullMessage(248 * MB, 250 * MB), /There isn't enough file storage left for this file \(248 MB of 250 MB used\)\. Nothing was uploaded\./);
  });
});

describe("local disk adapter", () => {
  const withRoot = async (fn) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hrms-files-"));
    try {
      await fn(createLocalFileStore({ root }), root);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };

  test("save, open, exists, list, usage and remove; employee files at the top folder", () =>
    withRoot(async (store, root) => {
      await store.save("employees", "a.jpg", Readable.from([Buffer.from("photo")]));
      await store.save("policies", "b.pdf", Readable.from([Buffer.from("%PDF-1.4")]));
      assert.ok(fs.existsSync(path.join(root, "a.jpg")));
      assert.ok(fs.existsSync(path.join(root, "policies", "b.pdf")));
      assert.equal(await store.exists("policies", "b.pdf"), true);
      const found = await store.open("policies", "b.pdf");
      assert.equal(found.size, 8);
      let text = "";
      for await (const chunk of found.stream) text += chunk;
      assert.equal(text, "%PDF-1.4");
      assert.deepEqual(await store.usage(), { bytes: 13, files: 2 });
      const listed = [];
      for await (const file of store.list()) listed.push(`${file.area}/${file.name}`);
      assert.deepEqual(listed.sort(), ["employees/a.jpg", "policies/b.pdf"]);
      assert.equal(await store.remove("policies", "b.pdf"), true);
      assert.equal(await store.remove("policies", "b.pdf"), false);
      assert.equal(await store.open("policies", "b.pdf"), null);
    }));

  test("names that would leave the folder are refused", () =>
    withRoot(async (store) => {
      for (const name of ["../x", "..", "a/b", ".hidden", ""]) {
        assert.equal(await store.open("policies", name), null);
        assert.equal(await store.exists("policies", name), false);
        await assert.rejects(store.save("policies", name, Readable.from(["x"])));
      }
      await assert.rejects(store.save("../up", "a.pdf", Readable.from(["x"])), /Unknown file area/);
    }));
});

// Runs the multer engine the way multer does.
const handle = (engine, { fieldname = "file", mimetype = "application/pdf", content }) =>
  new Promise((resolve) => {
    const file = { fieldname, mimetype, originalname: "x", stream: Readable.from(Array.isArray(content) ? content : [content]) };
    engine._handleFile({}, file, (error, info) => resolve({ error, info }));
  });

describe("upload engine", () => {
  test("streams into the store under a random name; records size and first bytes", async () => {
    const store = createMemoryFileStore();
    setFileStoreForTests(store);
    const { error, info } = await handle(createUploadStorage({ area: "policies" }), { content: Buffer.from("%PDF-1.7 body") });
    assert.equal(error, null);
    assert.match(info.filename, /^[0-9a-f-]{36}\.pdf$/);
    assert.equal(info.size, 13);
    assert.equal(info.storageArea, "policies");
    assert.equal(info.head.subarray(0, 5).toString(), "%PDF-");
    assert.equal(await store.exists("policies", info.filename), true);
    await removeUploadedFile({ filename: info.filename, storageArea: "policies" });
    assert.equal(store.files.size, 0);
  });

  test("refused when the budget is used up, with a plain 413 message", async () => {
    process.env.FILE_STORAGE_BUDGET_MB = "0.001"; // 1048 bytes
    const store = createMemoryFileStore();
    store.put("policies", "old.pdf", Buffer.alloc(1100));
    setFileStoreForTests(store);
    const { error } = await handle(createUploadStorage({ area: "policies" }), { content: Buffer.from("%PDF") });
    assert.equal(error.statusCode, 413);
    assert.equal(error.code, "STORAGE_FULL");
    assert.match(error.message, /File storage is full/);
    assert.equal(store.files.size, 1);
  });

  test("an upload that would pass the budget is stopped and nothing of it is kept", async () => {
    process.env.FILE_STORAGE_BUDGET_MB = "0.001";
    const store = createMemoryFileStore();
    store.put("policies", "old.pdf", Buffer.alloc(1000));
    setFileStoreForTests(store);
    const { error } = await handle(createUploadStorage({ area: "policies" }), { content: [Buffer.alloc(30), Buffer.alloc(30)] });
    assert.equal(error.statusCode, 413);
    assert.match(error.message, /isn't enough file storage left/);
    assert.deepEqual([...store.files.keys()], ["policies/old.pdf"]);
  });

  test("a field can have a tighter limit (profile photo 1 MB)", async () => {
    const store = createMemoryFileStore();
    setFileStoreForTests(store);
    const engine = createUploadStorage({ area: "employees", fieldLimits: { profilePicture: 10 }, fieldLimitMessages: { profilePicture: "Photo too large." } });
    const { error } = await handle(engine, { fieldname: "profilePicture", mimetype: "image/jpeg", content: Buffer.alloc(11) });
    assert.equal(error.statusCode, 400);
    assert.equal(error.message, "Photo too large.");
    assert.equal(store.files.size, 0);
    const ok = await handle(engine, { fieldname: "documents", mimetype: "image/jpeg", content: Buffer.alloc(11) });
    assert.equal(ok.error, null);
  });

  test("_removeFile removes what multer asks to clean up", async () => {
    const store = createMemoryFileStore();
    store.put("employees", "a.jpg", "x");
    setFileStoreForTests(store);
    await new Promise((resolve) => createUploadStorage({ area: "employees" })._removeFile({}, { filename: "a.jpg", storageArea: "employees" }, resolve));
    assert.equal(store.files.size, 0);
  });
});

// A response good enough for sendStoredFile.
const fakeResponse = () => {
  const chunks = [];
  const res = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(Buffer.from(chunk));
      done();
    },
  });
  res.headers = {};
  res.statusCode = 200;
  res.setHeader = (name, value) => (res.headers[name.toLowerCase()] = value);
  res.status = (code) => ((res.statusCode = code), res);
  res.json = (body) => ((res.body = body), res.end(), res);
  res.on("finish", () => res.emit("close"));
  res.text = () => Buffer.concat(chunks).toString();
  return res;
};

describe("sending a stored file", () => {
  test("streams it with private, no-store headers and the original name", async () => {
    const store = createMemoryFileStore();
    store.put("task-attachments", "a.pdf", "%PDF-hello");
    setFileStoreForTests(store);
    const res = fakeResponse();
    await sendStoredFile(res, { area: "task-attachments", name: "a.pdf", contentType: "application/pdf", downloadName: "Plan é.pdf", disposition: "attachment" });
    assert.equal(res.text(), "%PDF-hello");
    assert.equal(res.headers["content-type"], "application/pdf");
    assert.equal(res.headers["content-length"], "10");
    assert.equal(res.headers["cache-control"], "private, no-store");
    assert.match(res.headers["content-disposition"], /^attachment; filename="Plan _\.pdf"; filename\*=UTF-8''Plan%20%C3%A9\.pdf$/);
  });

  test("a record whose file is gone answers 404 'File missing, please upload again.'", async () => {
    setFileStoreForTests(createMemoryFileStore());
    const res = fakeResponse();
    await sendStoredFile(res, { area: "policies", name: "gone.pdf" });
    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, { message: FILE_MISSING_MESSAGE, code: "FILE_MISSING" });
    assert.equal(FILE_MISSING_MESSAGE, "File missing, please upload again.");
  });

  test("a read error mid-way ends the response instead of hanging", async () => {
    const stream = new PassThrough();
    setFileStoreForTests({ ...createMemoryFileStore(), open: async () => ({ stream, size: 5 }) });
    const res = fakeResponse();
    let destroyed = false;
    res.destroy = () => ((destroyed = true), res.emit("close"));
    const sending = sendStoredFile(res, { area: "policies", name: "a.pdf" });
    await new Promise((resolve) => setImmediate(resolve));
    stream.write("ab");
    res.headersSent = true;
    stream.destroy(new Error("disk gone"));
    await sending;
    assert.equal(destroyed, true);
  });
});

describe("usage, missing files and copying", () => {
  test("storageUsage reports the store's bytes against the budget", async () => {
    process.env.FILE_STORAGE_BUDGET_MB = "1";
    const store = createMemoryFileStore();
    store.put("employees", "a.jpg", Buffer.alloc(800 * 1024));
    setFileStoreForTests(store);
    const usage = await storageUsage();
    assert.equal(usage.driver, "memory");
    assert.equal(usage.files, 1);
    assert.equal(usage.level, "warn");
    assert.equal(usage.percent, 78.1);
  });

  test("every area's records are counted; removed attachments are ignored", async () => {
    const store = createMemoryFileStore();
    store.put("employees", "p1.jpg", "x");
    store.put("employees", "d1.pdf", "x");
    store.put("policies", "v1.pdf", "x");
    const docs = {
      employeePhotos: [{ profilePicture: { filename: "p1.jpg" } }, { profilePicture: { filename: "p2.jpg" } }],
      employeeDocuments: [{ documents: [{ filename: "d1.pdf" }, { filename: "d2.pdf" }] }],
      dailyReportFiles: [{ attachments: [{ storedName: "r1.pdf", removedAt: new Date() }] }],
      taskFiles: [{ attachments: [{ storedName: "t1.pdf" }] }],
      companyDocuments: [],
      policyFiles: [{ attachment: { filePath: "v2.pdf" }, versions: [{ attachment: { filePath: "v1.pdf" } }, { attachment: { filePath: "v2.pdf" } }] }],
    };
    const sources = FILE_SOURCES.map((source) => ({
      ...source,
      model: () => ({ find: () => ({ lean: () => ({ cursor: () => Readable.from(docs[source.key]) }) }) }),
    }));
    const rows = Object.fromEntries((await countMissingFiles(store, { sources })).map((row) => [row.key, row]));
    assert.deepEqual(
      Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, [row.records, row.files, row.missing, row.recordsMissing]])),
      {
        employeePhotos: [2, 2, 1, 1],
        employeeDocuments: [1, 2, 1, 1],
        dailyReportFiles: [0, 0, 0, 0],
        taskFiles: [1, 1, 1, 1],
        companyDocuments: [0, 0, 0, 0],
        policyFiles: [1, 2, 1, 1],
      }
    );
  });

  test("copy: dry run writes nothing; the real run skips files already there and keeps to the budget", async () => {
    const from = createMemoryFileStore();
    from.put("employees", "a.jpg", Buffer.alloc(400));
    from.put("policies", "b.pdf", Buffer.alloc(400));
    from.put("policies", "c.pdf", Buffer.alloc(400));
    const to = createMemoryFileStore();
    to.put("employees", "a.jpg", Buffer.alloc(400));

    const dry = await copyStoredFiles({ from, to, budgetBytes: 1000, dryRun: true });
    assert.deepEqual(dry, { files: 3, bytes: 1200, copied: 1, copiedBytes: 400, skipped: 1, refused: 1 });
    assert.equal(to.files.size, 1);

    const real = await copyStoredFiles({ from, to, budgetBytes: 1000, dryRun: false });
    assert.deepEqual(real, dry);
    assert.equal(to.files.size, 2);
    const again = await copyStoredFiles({ from, to, budgetBytes: 10_000, dryRun: false });
    assert.equal(again.skipped, 2);
    assert.equal(again.copied, 1);
  });
});

describe("every upload and download goes through the file store", () => {
  const srcFiles = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return srcFiles(full);
      return entry.name.endsWith(".js") ? [full] : [];
    });
  const root = path.resolve(import.meta.dirname, "../src");
  const files = srcFiles(root).filter((file) => !file.includes(`${path.sep}scripts${path.sep}`));

  test("no disk storage, sendFile, res.download or direct unlink outside shared/storage", () => {
    const offenders = [];
    for (const file of files) {
      if (file.includes(`${path.sep}shared${path.sep}storage${path.sep}`)) continue;
      const text = fs.readFileSync(file, "utf8");
      if (/diskStorage|\.sendFile\(|res\.download\(|\bunlink\(|private_uploads"/.test(text)) offenders.push(path.relative(root, file));
    }
    assert.deepEqual(offenders, []);
  });

  test("both upload middlewares use the store's engine", () => {
    for (const name of ["uploadFactory.js", "employeeUpload.js"]) {
      assert.match(fs.readFileSync(path.join(root, "middleware", name), "utf8"), /createUploadStorage\(/);
    }
  });

  test("the usage route is HR's and needs a signed-in user", () => {
    assert.match(
      routeSource(),
      /"\/storage\/usage",\s*protect,\s*requireAnyPermission\("user\.access\.manage", "employee\.create", "organization\.company\.manage"\)/
    );
  });
});

test("sizes read as KB under 1 MB", async () => {
  const { formatSize } = await import("../src/shared/storage/storageConfig.js");
  assert.equal(formatSize(0), "0 KB");
  assert.equal(formatSize(350 * 1024), "350 KB");
  assert.equal(formatSize(4.2 * MB), "4.2 MB");
  assert.equal(usageSummary(300 * 1024, 250 * MB).text, "300 KB of 250 MB used");
});
