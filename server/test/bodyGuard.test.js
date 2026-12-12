// Request body guards (middleware/bodyGuard.js), through a real Express 5
// app with the same order as app.js. No database.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { defaultBody, operatorKeyIn, rejectOperatorKeys } from "../src/middleware/bodyGuard.js";

describe("operatorKeyIn", () => {
  test("finds a $ key at any depth and names its path", () => {
    assert.equal(operatorKeyIn({ email: { $ne: null } }), "email.$ne");
    assert.equal(operatorKeyIn({ a: [{ b: { $gt: "" } }] }), "a.0.b.$gt");
    assert.equal(operatorKeyIn({ $where: "1" }), "$where");
  });

  test("ignores $ in values, and plain bodies", () => {
    assert.equal(operatorKeyIn({ note: "$100 paid", amount: "$5" }), null);
    assert.equal(operatorKeyIn({ lines: [{ code: "BASIC", amount: 10 }] }), null);
    assert.equal(operatorKeyIn(undefined), null);
    assert.equal(operatorKeyIn("text"), null);
  });
});

test("app.js runs both guards right after express.json, before the routes", async () => {
  const fs = await import("node:fs");
  const app = fs.readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const json = app.indexOf("app.use(express.json(");
  const guards = app.indexOf("app.use(defaultBody, rejectOperatorKeys)");
  const routes = app.indexOf('app.use("/api", dbProfileMiddleware, routes)');
  assert.ok(json >= 0 && guards > json && routes > guards);
});

describe("in an Express 5 app", () => {
  let server;
  let base;
  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(defaultBody, rejectOperatorKeys);
    // Like the leave approve alias: writes into req.body.
    app.patch("/x", (req, res) => {
      req.body.status = "Approved";
      const { note = "" } = req.body;
      res.json({ body: req.body, note });
    });
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  const send = (body) =>
    fetch(`${base}/x`, body === undefined ? { method: "PATCH" } : { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  test("a request without a body reaches the handler with {} (it was a 500)", async () => {
    const res = await send(undefined);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { body: { status: "Approved" }, note: "" });
  });

  test("an operator key is refused with 400 before the handler", async () => {
    const res = await send({ email: { $ne: null } });
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, /email\.\$ne/);
  });

  test("ordinary bodies pass unchanged", async () => {
    const res = await send({ note: "costs $5" });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).note, "costs $5");
  });
});
