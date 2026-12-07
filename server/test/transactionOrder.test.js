// Operations of one MongoDB transaction must run one at a time: started
// in parallel, MongoDB refuses them ("Only servers in a sharded cluster
// can start a new transaction at the active transaction number"). Found
// by the smoke test on choosing an optional holiday. Models are stubbed;
// a query run with a session counts how many are in flight at once.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { chooseOptionalHoliday } from "../src/modules/attendance/services/holidayService.js";
import { loadEmployeeCalendar } from "../src/modules/attendance/services/workCalendar.js";
import { loadShiftForEmployee } from "../src/modules/attendance/services/shiftRules.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import Attendance from "../src/modules/attendance/models/Attendance.js";
import OptionalHolidayChoice from "../src/modules/attendance/models/OptionalHolidayChoice.js";
import Shift from "../src/modules/attendance/models/Shift.js";
import Company from "../src/modules/organization/models/Company.js";
import Location from "../src/modules/organization/models/Location.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";

const SESSION = { withTransaction: async (work) => work(), endSession: async () => {} };
let inFlight = 0;
let maxInFlight = 0;

// A chainable query resolving to `value`; with SESSION it takes a tick
// and is counted while it runs.
const query = (value) => {
  let session = null;
  const q = {
    select: () => q,
    lean: () => q,
    populate: () => q,
    sort: () => q,
    session: (s) => {
      session = s;
      return q;
    },
    then: (resolve, reject) => {
      if (session !== SESSION) return Promise.resolve(value).then(resolve, reject);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return new Promise((done) => setTimeout(done, 1))
        .then(() => {
          inFlight -= 1;
          return value;
        })
        .then(resolve, reject);
    },
  };
  return q;
};

describe("no parallel operations inside a transaction", () => {
  afterEach(() => {
    mock.restoreAll();
    inFlight = 0;
    maxInFlight = 0;
  });

  test("choosing an optional holiday", async () => {
    mock.method(mongoose, "startSession", async () => SESSION);
    const holiday = { _id: "64b0000000000000000000a1", type: "Optional", date: "2099-12-24", isActive: true, company: "64b0000000000000000000c1", states: [], locations: [] };
    mock.method(Holiday, "findById", () => query(holiday));
    mock.method(Company, "findById", () => query({ optionalHolidaysPerYear: 2 }));
    mock.method(OptionalHolidayChoice, "countDocuments", () => query(0));
    mock.method(OptionalHolidayChoice, "exists", () => query(null));
    mock.method(LeaveRequest, "exists", () => query(null));
    mock.method(Attendance, "exists", () => query(null));
    mock.method(OptionalHolidayChoice, "create", async ([doc]) => [{ toObject: () => doc }]);
    const employee = { _id: "64b0000000000000000000e1", company: "64b0000000000000000000c1", locationId: null };
    const choice = await chooseOptionalHoliday(holiday._id, employee, "u1").catch((error) => error);
    assert.ok(!(choice instanceof Error), choice?.message);
    assert.equal(maxInFlight, 1, `max ${maxInFlight} queries in flight`);
  });

  test("an employee's calendar and shift loaded inside a transaction", async () => {
    mock.method(Company, "findById", () => query({ workingDays: [1, 2, 3, 4, 5, 6] }));
    mock.method(Holiday, "find", () => query([]));
    mock.method(OptionalHolidayChoice, "find", () => query([]));
    mock.method(Location, "find", () => query([]));
    mock.method(Location, "findById", () => query({ shift: "64b0000000000000000000b2" }));
    mock.method(Shift, "findById", () => query(null));
    mock.method(Shift, "findOne", () => query(null));
    const employee = { _id: "64b0000000000000000000e1", company: "64b0000000000000000000c1", locationId: "64b0000000000000000000d1", shift: "64b0000000000000000000b1" };
    await loadEmployeeCalendar(employee, { from: "2026-12-01", to: "2026-12-31", session: SESSION });
    await loadShiftForEmployee(employee, SESSION);
    assert.equal(maxInFlight, 1);
  });
});
