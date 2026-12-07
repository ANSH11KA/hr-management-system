// Employee history: the employee PUT can't change organization fields;
// promotions and corrections; the history list. No database access.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { lockedFieldChanges, lockedFieldsMessage } from "../src/modules/employees/utils/employeeOrgLock.js";
import {
  CORRECTION_TYPE,
  RECORD_TYPES,
  TRANSFER_TYPES,
  assertChangeFitsType,
  changedFields,
  validateCorrectionReason,
} from "../src/modules/organization/services/transferRules.js";
import { correctEmployeeAssignment } from "../src/modules/organization/services/employeeTransferService.js";
import { assertCanSeeHistory, buildEmployeeHistory, getEmployeeHistoryFor } from "../src/modules/employees/services/employeeHistoryService.js";
import EmployeeTransfer from "../src/modules/organization/models/EmployeeTransfer.js";
import Employee from "../src/modules/employees/models/Employee.js";

const id = (n) => `64b00000000000000000${String(n).padStart(4, "0")}`;
const status = (code) => (error) => error.statusCode === code;

afterEach(() => mock.restoreAll());

describe("employee PUT: locked organization fields", () => {
  const employee = {
    department: "Sales",
    designation: "Executive",
    departmentId: id(1),
    subDepartmentId: null,
    designationId: { _id: id(2) },
    jobLevelId: id(3),
    manager: id(4),
    functionalManager: null,
    projectManagers: [id(5), id(6)],
    siteManager: null,
  };

  test("sending the current values back is fine (forms send everything)", () => {
    assert.deepEqual(
      lockedFieldChanges(
        {
          department: " Sales ",
          designation: "Executive",
          departmentId: id(1),
          subDepartmentId: "",
          designationId: id(2),
          manager: id(4),
          functionalManager: "",
          projectManagers: JSON.stringify([id(6), id(5)]),
          siteManager: "",
          phone: "9999999999",
        },
        employee
      ),
      []
    );
    assert.deepEqual(lockedFieldChanges({}, employee), []);
  });

  test("a different value is refused, each field named once", () => {
    assert.deepEqual(lockedFieldChanges({ department: "Marketing", departmentId: id(9) }, employee), ["Department"]);
    assert.deepEqual(lockedFieldChanges({ manager: "" }, employee), ["Reporting manager"]);
    assert.deepEqual(lockedFieldChanges({ functionalManager: id(7) }, employee), ["Functional manager"]);
    assert.deepEqual(lockedFieldChanges({ projectManagers: [id(5)] }, employee), ["Project managers"]);
    assert.deepEqual(lockedFieldChanges({ projectManagers: "not json" }, employee), ["Project managers"]);
    assert.deepEqual(lockedFieldChanges({ jobLevelId: id(8), subDepartmentId: id(8), siteManager: id(8) }, employee), [
      "Sub-department",
      "Job level",
      "Site manager",
    ]);
    assert.match(lockedFieldsMessage(["Department", "Job level"]), /^Department, Job level can't be changed here.*Correct a mistake/);
  });

  test("company, business unit and location are locked too", () => {
    const placed = { ...employee, company: id(10), businessUnitId: null, locationId: id(11) };
    assert.deepEqual(lockedFieldChanges({ company: id(10), businessUnitId: "", locationId: { _id: id(11) } }, placed), []);
    assert.deepEqual(lockedFieldChanges({ company: id(12), businessUnitId: id(13), locationId: "" }, placed), ["Company", "Business unit", "Location"]);
  });
});

describe("promotions and corrections", () => {
  const from = { department: id(1), designation: id(2), jobLevel: id(3), reportingManager: id(4), projectManagers: [] };

  test("Promotion is a transfer type; Correction is a record type only", () => {
    assert.ok(TRANSFER_TYPES.includes("Promotion"));
    assert.ok(!TRANSFER_TYPES.includes(CORRECTION_TYPE));
    assert.ok(RECORD_TYPES.includes(CORRECTION_TYPE));
    assert.ok(EmployeeTransfer.schema.path("transferType").enumValues.includes(CORRECTION_TYPE));
    assert.ok(EmployeeTransfer.schema.path("auditHistory").schema.path("action").enumValues.includes("Corrected"));
  });

  test("something must change; a promotion must change designation or job level", () => {
    assert.throws(() => assertChangeFitsType({ transferType: "Multiple Changes", from, to: { ...from } }), /Nothing changes/);
    assert.throws(
      () => assertChangeFitsType({ transferType: "Promotion", from, to: { ...from, reportingManager: id(9) } }),
      /promotion must change the designation or the job level/
    );
    assert.deepEqual(assertChangeFitsType({ transferType: "Promotion", from, to: { ...from, jobLevel: id(9) } }), ["jobLevel"]);
    assert.deepEqual(changedFields(from, { ...from, designation: id(9), projectManagers: [id(7)] }), ["designation", "projectManagers"]);
  });

  test("a correction says what was wrong", () => {
    assert.throws(() => validateCorrectionReason("typo"), status(400));
    assert.throws(() => validateCorrectionReason(undefined), status(400));
    assert.throws(() => validateCorrectionReason("x".repeat(2001)), status(400));
    assert.equal(validateCorrectionReason("  Entered the wrong department at joining "), "Entered the wrong department at joining");
  });
});

describe("correct a mistake (models stubbed)", () => {
  const HR = id(100);
  const EMPLOYEE = id(300);
  const query = (value) => {
    const q = { select: () => q, lean: () => q, session: () => q, then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
    return q;
  };
  const fakeSession = () =>
    mock.method(mongoose, "startSession", async () => ({ withTransaction: async (work) => work(), endSession: async () => {} }));
  const valid = { employeeId: EMPLOYEE, to: { department: id(9) }, reason: "Entered the wrong department", correctedBy: HR };

  test("checks the request before touching the database", async () => {
    const start = mock.method(mongoose, "startSession");
    await assert.rejects(correctEmployeeAssignment({ ...valid, employeeId: "x" }), status(400));
    await assert.rejects(correctEmployeeAssignment({ ...valid, to: null }), /corrected assignment is required/);
    await assert.rejects(correctEmployeeAssignment({ ...valid, reason: "oops" }), /at least 10 characters/);
    assert.equal(start.mock.callCount(), 0);
  });

  test("not one's own record, not a missing employee, not while a transfer is open", async () => {
    fakeSession();
    mock.method(Employee, "findById", () => query({ _id: EMPLOYEE, user: HR }));
    await assert.rejects(correctEmployeeAssignment(valid), status(403));

    Employee.findById.mock.restore();
    mock.method(Employee, "findById", () => query(null));
    await assert.rejects(correctEmployeeAssignment(valid), status(404));

    Employee.findById.mock.restore();
    mock.method(Employee, "findById", () => query({ _id: EMPLOYEE, user: id(301) }));
    mock.method(EmployeeTransfer, "findOne", () => query({ transferNumber: "TRF-20261207-ABCD1234", status: "Pending" }));
    await assert.rejects(correctEmployeeAssignment(valid), (error) => error.statusCode === 409 && /TRF-20261207-ABCD1234/.test(error.message));
  });
});

describe("history list", () => {
  test("transfers, promotions, corrections and lifecycle actions, newest first", () => {
    const events = buildEmployeeHistory({
      transfers: [
        {
          _id: "t1",
          transferType: "Department Transfer",
          transferNumber: "TRF-1",
          appliedAt: new Date("2026-03-01T10:00:00Z"),
          reason: "Restructure",
          appliedBy: { _id: "u1", name: "Asha" },
          from: { department: { _id: id(1), name: "Sales" } },
          to: { department: { _id: id(2), name: "Marketing" } },
        },
        {
          _id: "t2",
          transferType: "Promotion",
          appliedAt: new Date("2026-09-01T10:00:00Z"),
          from: { jobLevel: id(3) },
          to: { jobLevel: id(4) },
        },
        { _id: "t3", transferType: "Correction", appliedAt: new Date("2026-06-01T10:00:00Z"), from: {}, to: { siteManager: id(5) } },
      ],
      lifecycle: [{ _id: "l1", action: "confirm", fromStage: "probation", toStage: "confirmed", effectiveDate: "2026-07-01", at: new Date("2026-07-01T05:00:00Z") }],
    });
    assert.deepEqual(
      events.map((event) => [event.id, event.kind]),
      [
        ["t2", "promotion"],
        ["l1", "lifecycle"],
        ["t3", "correction"],
        ["t1", "transfer"],
      ]
    );
    assert.deepEqual(events[3].changed, ["department"]);
    assert.deepEqual(events[3].by, { _id: "u1", name: "Asha" });
    assert.equal(events[1].toStage, "confirmed");
  });
});

describe("employee PUT: employment status", () => {
  test("changes only through the lifecycle", () => {
    assert.deepEqual(lockedFieldChanges({ employmentStatus: "active" }, { employmentStatus: "active" }), []);
    assert.deepEqual(lockedFieldChanges({ employmentStatus: "active" }, { employmentStatus: "inactive" }), ["Employment status"]);
    assert.match(lockedFieldsMessage(["Employment status"]), /^Employment status changes through the employment lifecycle/);
    assert.match(lockedFieldsMessage(["Department", "Employment status"]), /^Department can't be changed here\..* Employment status changes/);
  });
});

describe("who sees an employee's history", () => {
  afterEach(() => mock.restoreAll());
  const ME = "64b0000000000000000000d1";
  const REPORT = "64b0000000000000000000d2";
  const OTHER = "64b0000000000000000000d3";
  const query = (value) => {
    const q = { select: () => q, lean: () => q, session: () => q, populate: () => q, then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
    return q;
  };
  const stubModels = () => {
    mock.method(Employee, "findById", (id) => query({ _id: id, manager: null, employment: { history: [] } }));
    mock.method(EmployeeTransfer, "find", () => query([]));
  };
  const viewer = (fields) => ({ isHr: false, employeeId: ME, isReport: async (target) => String(target._id) === REPORT, ...fields });

  test("the rule: HR, oneself, or a report", () => {
    assert.doesNotThrow(() => assertCanSeeHistory({ isHr: true }));
    assert.doesNotThrow(() => assertCanSeeHistory({ isSelf: true }));
    assert.doesNotThrow(() => assertCanSeeHistory({ isReport: true }));
    assert.throws(() => assertCanSeeHistory({}), (error) => error.statusCode === 403);
  });

  test("an employee sees their own; a manager their report's; not someone else's", async () => {
    stubModels();
    assert.deepEqual(await getEmployeeHistoryFor(ME, viewer()), { events: [] });
    assert.deepEqual(await getEmployeeHistoryFor(REPORT, viewer()), { events: [] });
    await assert.rejects(getEmployeeHistoryFor(OTHER, viewer()), /only your own history and your team's/);
    await assert.rejects(getEmployeeHistoryFor(OTHER, viewer({ employeeId: null })), (error) => error.statusCode === 403);
  });

  test("HR sees anyone's, even without an employee record", async () => {
    stubModels();
    assert.deepEqual(await getEmployeeHistoryFor(OTHER, viewer({ isHr: true, employeeId: null })), { events: [] });
  });
});
