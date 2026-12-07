// requirePermission also sets req.permissions, so a handler behind it
// alone sees its scope (a DAR file removal by a manager was refused as
// "not found" because its scope fell back to "own").
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { requireAnyPermission, requirePermission } from "../src/middleware/permission.js";
import Role from "../src/modules/users/models/Role.js";

const run = (middleware, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ next: false, status: this.statusCode, body });
        return this;
      },
    };
    middleware(req, res, (error) => resolve({ next: true, error }));
  });

describe("permission middleware", () => {
  afterEach(() => mock.restoreAll());
  // No Role documents: the legacy role's default codes apply.
  const manager = () => ({ user: { _id: new mongoose.Types.ObjectId(), role: "manager", roles: [] } });

  test("requirePermission lets the user through and sets req.permissions", async () => {
    mock.method(Role, "aggregate", async () => []);
    const req = manager();
    const out = await run(requirePermission("dar.update"), req);
    assert.equal(out.next, true);
    assert.ok(req.permissions.includes("dar.team.read"));
  });

  test("requirePermission refuses a code the user lacks", async () => {
    mock.method(Role, "aggregate", async () => []);
    const req = manager();
    const out = await run(requirePermission("dar.org.read"), req);
    assert.equal(out.status, 403);
    assert.equal(req.permissions, undefined);
  });

  test("requireAnyPermission still sets req.permissions", async () => {
    mock.method(Role, "aggregate", async () => []);
    const req = manager();
    const out = await run(requireAnyPermission("dar.org.read", "dar.team.read"), req);
    assert.equal(out.next, true);
    assert.ok(Array.isArray(req.permissions));
  });
});
