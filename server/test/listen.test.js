// src/config/listen.js: the API logs "API running" only when it is really
// listening. Express 5 passes a listen error (e.g. EADDRINUSE) to the same
// callback, which used to log "API running" anyway.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import express from "express";

import { listenCallback } from "../src/config/listen.js";

const fakeLogger = () => {
  const lines = [];
  return {
    lines,
    info: (msg, fields) => lines.push({ level: "info", msg, fields }),
    error: (msg, fields) => lines.push({ level: "error", msg, fields }),
    level: () => "info",
  };
};

describe("listenCallback", () => {
  test("listening: logs API running, doesn't exit", () => {
    const log = fakeLogger();
    const exits = [];
    listenCallback(5000, { log, exit: (code) => exits.push(code) })();
    assert.deepEqual(log.lines.map((l) => [l.level, l.msg]), [["info", "API running"]]);
    assert.equal(log.lines[0].fields.port, 5000);
    assert.deepEqual(exits, []);
  });

  test("port in use: logs the error, never API running, exits 1", () => {
    const log = fakeLogger();
    const exits = [];
    listenCallback(5000, { log, exit: (code) => exits.push(code) })(Object.assign(new Error("listen EADDRINUSE"), { code: "EADDRINUSE" }));
    assert.equal(log.lines.length, 1);
    assert.equal(log.lines[0].level, "error");
    assert.match(log.lines[0].msg, /5000 is already in use/);
    assert.deepEqual(exits, [1]);
  });

  test("any other listen error: logged, exits 1", () => {
    const log = fakeLogger();
    const exits = [];
    listenCallback(80, { log, exit: (code) => exits.push(code) })(Object.assign(new Error("listen EACCES"), { code: "EACCES" }));
    assert.equal(log.lines[0].level, "error");
    assert.deepEqual(exits, [1]);
  });

  test("a real Express app on a busy port gets the error path", async () => {
    const blocker = net.createServer();
    await new Promise((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const { port } = blocker.address();
    const log = fakeLogger();
    let server;
    const exitCode = await new Promise((resolve) => {
      server = express().listen(port, "127.0.0.1", listenCallback(port, { log, exit: resolve }));
    });
    server.close();
    await new Promise((resolve) => blocker.close(resolve));
    assert.equal(exitCode, 1);
    assert.ok(!log.lines.some((l) => l.msg === "API running"));
  });
});
