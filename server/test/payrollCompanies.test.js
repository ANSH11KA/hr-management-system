// GET /payroll/companies: the payroll pages' company picker. Only id and
// name of active companies, for anyone with a payroll or salary permission.
import { afterEach, test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import { companies } from "../src/modules/payroll/controllers/payrollSettings.js";
import Company from "../src/modules/organization/models/Company.js";

afterEach(() => mock.restoreAll());

test("lists only id and name of active companies", async () => {
  const id = new mongoose.Types.ObjectId();
  let filter = null;
  let fields = null;
  mock.method(Company, "find", (f) => {
    filter = f;
    const q = {
      select: (s) => {
        fields = s;
        return q;
      },
      sort: () => q,
      lean: async () => [{ _id: id, name: "Acme", pan: "AAAAA0000A" }],
    };
    return q;
  });
  let body = null;
  await companies({}, { json: (b) => (body = b) }, (error) => assert.fail(error));
  assert.deepEqual(filter, { isActive: { $ne: false } });
  assert.equal(fields, "name");
  assert.deepEqual(body, { companies: [{ _id: id, name: "Acme" }] });
});

test("the route needs a payroll or salary permission", () => {
  const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
  assert.match(routes, /r\.get\("\/payroll\/companies", protect, viewPayrollSetup, payrollSettings\.companies\);/);
});
