// Payroll > Salaries says why it is empty: the roster carries how many
// active employees have no company; the read-only check before a pay run
// counts the same. No database: the models are mocked.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import Employee from "../src/modules/employees/models/Employee.js";
import SalaryAssignment from "../src/modules/payroll/models/SalaryAssignment.js";
import SalaryProposal from "../src/modules/payroll/models/SalaryProposal.js";
import PayrollSettings from "../src/modules/payroll/models/PayrollSettings.js";
import { activeWithoutCompanyFilter, salaryRoster } from "../src/modules/payroll/services/assignmentService.js";
import { summariseCompanyCounts } from "../src/modules/payroll/services/employeeCompanyCounts.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "limit", "lean"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

afterEach(() => mock.restoreAll());

describe("Salaries: an empty company says why", () => {
  test("the roster carries the count of active employees with no company (counts only)", async () => {
    const counted = [];
    mock.method(Employee, "find", () => chain([]));
    mock.method(Employee, "countDocuments", async (filter) => {
      counted.push(filter);
      return 7;
    });
    mock.method(SalaryAssignment, "find", () => chain([]));
    mock.method(SalaryProposal, "find", () => chain([]));
    mock.method(PayrollSettings, "findOne", () => chain({ mode: "simple" }));
    const out = await salaryRoster(String(oid()));
    assert.deepEqual(out.rows, []);
    assert.equal(out.withoutCompany, 7);
    assert.equal(out.mode, "simple");
    assert.deepEqual(counted, [{ company: null, employmentStatus: { $in: ["active", "probation"] } }]);
  });

  test("no company means null or missing; only active and probation count", () => {
    assert.deepEqual(activeWithoutCompanyFilter(), { company: null, employmentStatus: { $in: ["active", "probation"] } });
  });
});

describe("the read-only check before a pay run", () => {
  test("counts with a company, with none, and with a company that no longer exists", () => {
    const a = oid();
    const b = oid();
    const gone = oid();
    const out = summariseCompanyCounts(
      [
        { _id: a, n: 4 },
        { _id: null, n: 7 },
        { _id: gone, n: 1 },
      ],
      [{ _id: a }, { _id: b }]
    );
    assert.deepEqual(out, { active: 12, withCompany: 4, withoutCompany: 7, unknownCompany: 1, companies: 2, companiesWithEmployees: 1 });
  });

  test("the script only reads and prints counts", () => {
    const script = fs.readFileSync(new URL("../src/scripts/countEmployeesWithoutCompany.js", import.meta.url), "utf8");
    assert.match(script, /mongoose\.set\("autoIndex", false\)/);
    assert.match(script, /mongoose\.set\("autoCreate", false\)/);
    assert.doesNotMatch(script, /updateOne|updateMany|insert|delete|save\(|create\(|firstName|employeeId:/);
    const service = fs.readFileSync(new URL("../src/modules/payroll/services/employeeCompanyCounts.js", import.meta.url), "utf8");
    assert.doesNotMatch(service, /updateOne|updateMany|insert|delete|save\(|create\(/);
  });
});
