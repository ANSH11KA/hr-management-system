// A manager sees their team (direct and indirect reports) and nobody else,
// in every module with team- or organisation-scoped reads behind
// requirePermission / requireAnyPermission. Permissions come from the
// default manager role; nothing checks role names.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import Employee from "../src/modules/employees/models/Employee.js";
import User from "../src/modules/users/models/User.js";
import Role from "../src/modules/users/models/Role.js";
import Permission from "../src/modules/users/models/Permission.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import LeaveType from "../src/modules/leave/models/LeaveType.js";
import Attendance from "../src/modules/attendance/models/Attendance.js";
import AttendanceRegularisation from "../src/modules/attendance/models/AttendanceRegularisation.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import OptionalHolidayChoice from "../src/modules/attendance/models/OptionalHolidayChoice.js";
import Company from "../src/modules/organization/models/Company.js";
import Location from "../src/modules/organization/models/Location.js";
import EmployeeTransfer from "../src/modules/organization/models/EmployeeTransfer.js";

import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { requirePermission } from "../src/middleware/permission.js";
import { listLeaves } from "../src/modules/leave/controllers/leave.js";
import { listAll, monthlyReport } from "../src/modules/attendance/controllers/attendance.js";
import { listRegularisationsForReview } from "../src/modules/attendance/services/regularisationService.js";
import { listHolidays } from "../src/modules/attendance/services/holidayService.js";
import { getEmployee, history, listEmployees } from "../src/modules/employees/controllers/employee.js";
import { buildLeaveReport } from "../src/modules/leave/services/leaveReport.js";

const oid = () => new mongoose.Types.ObjectId();
const MGR = oid(); // the manager's employee record
const REPORT = oid(); // reports to MGR
const INDIRECT = oid(); // reports to REPORT
const OTHER_MGR = oid();
const OUTSIDER = oid(); // reports to OTHER_MGR
const OWN_COMPANY = oid();
const OTHER_COMPANY = oid();
const managerOf = { [String(REPORT)]: MGR, [String(INDIRECT)]: REPORT, [String(OUTSIDER)]: OTHER_MGR };
const team = [String(REPORT), String(INDIRECT)];

const managerUser = { _id: oid(), role: "manager", roles: [], directPermissions: [], deniedPermissions: [], isActive: true };
const managerReq = (extra = {}) => ({
  user: managerUser,
  employee: { _id: MGR, company: OWN_COMPANY, locationId: null },
  permissions: DEFAULT_ROLE_PERMISSIONS.manager,
  query: {},
  params: {},
  body: {},
  ...extra,
});

// A query that resolves to `value` whatever is chained on it.
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "skip", "limit", "lean", "session", "collation"]) q[m] = () => q;
  q.distinct = async () => [];
  q.exec = async () => value;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

// Employee.find: the reporting tree above; anything else is captured.
let captured;
const employeeFind = (filter = {}) => {
  const parents = filter.manager?.$in?.map(String);
  if (parents) return chain(Object.entries(managerOf).filter(([, m]) => parents.includes(String(m))).map(([id]) => ({ _id: new mongoose.Types.ObjectId(id) })));
  if (filter.manager?.$ne === null) return chain(Object.entries(managerOf).map(([id, m]) => ({ _id: new mongoose.Types.ObjectId(id), manager: m })));
  captured.employee.push(filter);
  return chain([]);
};
const employeeById = (id) => chain(managerOf[String(id)] !== undefined || [MGR, OTHER_MGR].map(String).includes(String(id)) ? { _id: id, manager: managerOf[String(id)] ?? null, employment: { history: [] }, toObject() { return { ...this }; } } : null);

const run = async (handler, req) => {
  const out = { status: 200, body: undefined };
  const res = {
    status(code) { out.status = code; return res; },
    json(body) { out.body = body; return res; },
    send(body) { out.body = body; return res; },
    set() { return res; },
    setHeader() {},
  };
  await handler(req, res, (error) => {
    if (error) { out.status = error.statusCode || error.status || 500; out.body = { message: error.message }; }
  });
  return out;
};
const ids = (value) => (value?.$in || []).map(String).sort();

beforeEach(() => {
  captured = { employee: [], leave: [], attendance: [], regularisation: [], holiday: [] };
  mock.method(Employee, "find", employeeFind);
  mock.method(Employee, "findById", employeeById);
  mock.method(Employee, "countDocuments", async () => 0);
  mock.method(User, "find", () => chain([]));
  mock.method(User, "findById", () => chain(managerUser));
  mock.method(Role, "aggregate", async () => []);
  mock.method(Permission, "find", () => chain([]));
  mock.method(LeaveRequest, "find", (filter) => { captured.leave.push(filter); return chain([]); });
  mock.method(LeaveType, "find", () => chain([]));
  mock.method(LeaveType, "updateOne", async () => ({}));
  mock.method(Attendance, "find", (filter) => { captured.attendance.push(filter); return chain([]); });
  mock.method(AttendanceRegularisation, "find", (filter) => { captured.regularisation.push(filter); return chain([]); });
  mock.method(Holiday, "find", (filter) => { captured.holiday.push(filter); return chain([]); });
  mock.method(OptionalHolidayChoice, "find", () => chain([]));
  mock.method(Company, "find", () => chain([]));
  mock.method(Company, "findById", () => chain(null));
  mock.method(Location, "find", () => chain([]));
  mock.method(Location, "findById", () => chain(null));
  mock.method(EmployeeTransfer, "find", () => chain([]));
});
afterEach(() => mock.restoreAll());

describe("a manager sees their team, not others", () => {
  test("leave: the list holds the team's requests (and any waiting for them), never an outsider's otherwise", async () => {
    const all = await run(listLeaves, managerReq());
    assert.equal(all.status, 200);
    const filter = captured.leave.at(-1);
    assert.deepEqual(ids(filter.$or[0].employee), [...team].sort());
    assert.equal(String(filter.$or[1].currentApprovers), String(managerUser._id));

    await run(listLeaves, managerReq({ query: { employeeId: String(OUTSIDER) } }));
    const outsider = captured.leave.at(-1);
    // An outsider's request only if it waits for this manager (approval chain).
    assert.equal(String(outsider.currentApprovers), String(managerUser._id));
  });

  test("attendance: the team's records; an outsider's is refused", async () => {
    const all = await run(listAll, managerReq());
    assert.equal(all.status, 200);
    assert.deepEqual(ids(captured.attendance.at(-1).employee), [...team].sort());
    const outsider = await run(listAll, managerReq({ query: { employee: String(OUTSIDER) } }));
    assert.equal(outsider.status, 403);
  });

  test("regularisation: requests to review come from the team only", async () => {
    await listRegularisationsForReview(managerUser, { _id: MGR }, {});
    assert.deepEqual(ids(captured.regularisation.at(-1).employee), [...team].sort());
  });

  test("employees: the list is the team; an outsider's profile is refused", async () => {
    const list = await run(listEmployees, managerReq());
    assert.equal(list.status, 200);
    assert.deepEqual(ids(captured.employee.at(-1)._id), [...team].sort());
    const outsider = await run(getEmployee, managerReq({ params: { id: String(OUTSIDER) } }));
    assert.equal(outsider.status, 403);
  });

  test("holidays: a manager without holiday.manage sees only their own company's, whatever they ask for", async () => {
    await listHolidays({ user: managerUser, employee: managerReq().employee, query: { company: String(OTHER_COMPANY) } });
    const filter = captured.holiday.at(-1);
    assert.deepEqual(filter.$or.map((c) => (c.company === null ? null : String(c.company))), [String(OWN_COMPANY), null]);
  });

  test("transfers: organisation only (organization.transfer.manage); a manager is refused", async () => {
    assert.ok(!DEFAULT_ROLE_PERMISSIONS.manager.includes("organization.transfer.manage"));
    const out = { status: 200 };
    const res = { status(code) { out.status = code; return res; }, json() { return res; } };
    let passed = false;
    await requirePermission("organization.transfer.manage")({ user: managerUser }, res, () => { passed = true; });
    assert.equal(passed, false);
    assert.equal(out.status, 403);
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    const transferRoutes = routes.match(/r\.\w+\(\s*"\/organization\/transfers[^)]*\)/g) || [];
    assert.ok(transferRoutes.length >= 7);
    for (const route of transferRoutes) assert.match(route, /manageTransfers/);
  });

  test("history: a report's (also indirect) is shown; an outsider's is refused", async () => {
    assert.equal((await run(history, managerReq({ params: { id: String(REPORT) } }))).status, 200);
    assert.equal((await run(history, managerReq({ params: { id: String(INDIRECT) } }))).status, 200);
    assert.equal((await run(history, managerReq({ params: { id: String(OUTSIDER) } }))).status, 403);
  });

  test("reports: the monthly attendance report and the leave report cover the team only", async () => {
    const monthly = await run(monthlyReport, managerReq({ query: { month: "2026-11" } }));
    assert.equal(monthly.status, 200, monthly.body?.message);
    assert.deepEqual(ids(captured.employee.at(-1)._id), [...team].sort());

    await buildLeaveReport({ from: "2026-11-01", to: "2026-11-30" }, { permissions: DEFAULT_ROLE_PERMISSIONS.manager, employee: { _id: MGR } });
    assert.deepEqual(ids(captured.leave.at(-1).employee), [...team].sort());
  });
});
