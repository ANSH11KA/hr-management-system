import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { assertDatabaseBeforeConnect, dbNameFromUri } from "../src/config/dbGuard.js";

describe("dev database guard", () => {
  test("reads the database name from the URI", () => {
    assert.equal(dbNameFromUri("mongodb+srv://u:p@cluster.example.net/hrms_dev?retryWrites=true"), "hrms_dev");
    assert.equal(dbNameFromUri("mongodb://localhost:27017/hrms"), "hrms");
    assert.equal(dbNameFromUri("mongodb+srv://u:p@cluster.example.net/?retryWrites=true"), "test", "driver default");
    assert.equal(dbNameFromUri("mongodb+srv://u:p@cluster.example.net"), "test");
    assert.throws(() => dbNameFromUri("postgres://x/y"));
  });

  test("stops before connecting when the name isn't the expected one", () => {
    assert.throws(() => assertDatabaseBeforeConnect("mongodb+srv://u:p@c.example.net/hrms", "hrms_dev"), /expected "hrms_dev"/);
    assert.equal(assertDatabaseBeforeConnect("mongodb+srv://u:p@c.example.net/hrms_dev", "hrms_dev"), "hrms_dev");
    assert.equal(assertDatabaseBeforeConnect("mongodb+srv://u:p@c.example.net/hrms", undefined), "hrms", "no expectation: production unaffected");
  });

  test("never prints the connection string", () => {
    const logged = [];
    const original = console.log;
    console.log = (...args) => logged.push(args.join(" "));
    try {
      assertDatabaseBeforeConnect("mongodb+srv://user:secret@c.example.net/hrms_dev", "hrms_dev");
    } finally {
      console.log = original;
    }
    assert.doesNotMatch(logged.join("\n"), /secret|user|example\.net/);
  });
});
