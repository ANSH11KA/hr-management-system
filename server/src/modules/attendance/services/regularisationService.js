import mongoose from "mongoose";
import { recordLockedChange } from "../../payroll/services/lockedChanges.js";

import Attendance from "../models/Attendance.js";
import AttendanceRegularisation from "../models/AttendanceRegularisation.js";
import Employee from "../../employees/models/Employee.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import { getSubordinateIds } from "../../leave/services/leaveService.js";
import { chainHasReviewer } from "../../employees/services/reviewerChain.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";
import { todayStr } from "../../../shared/utils/time.js";
import { leaveDaysByDate, offDayReason } from "./attendanceDays.js";
import {
  MANUAL_ENTRY_WINDOW_DAYS,
  assertCanReviewFullDay,
  assertCanReviewRegularisation,
  canReviewRequest,
  fullDayFields,
  regularisedFields,
  validateFullDayRequest,
  validateRegularisationInput,
} from "./regularisationRules.js";
import { loadShiftForEmployee, shiftSnapshot } from "./shiftRules.js";
import { loadEmployeeCalendar } from "./workCalendar.js";

// Attendance regularisation (rules in regularisationRules.js).
//   attendance.regularise             ask for one's own days
//   attendance.regularisation.review  approve / reject; scope is everyone
//                                     with attendance.org.read, otherwise
//                                     direct and indirect reports
// A "full_day" request (raise a Half day to Full day) is approved only by
// HR; other reviewers do not see it.
// HR users ask too (they are employees). Their request goes to their
// manager, or to another HR user when they have no active manager; nobody
// reviews their own (regularisationRules.js).
//   attendance.manual_entry           HR enters a day for an employee
//                                     (createManualEntry): an approved
//                                     request with source "hr"

// "HR" here means organisation-wide attendance (attendance.org.read), the
// same as for the requester (requesterContexts), not a role name.

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

const isId = (value) => mongoose.isValidObjectId(value) && String(value).length === 24;

const dateOf = (value) => (value ? todayStr(new Date(value)) : null);

const EMPLOYEE_FIELDS = "employeeId department personal.firstName personal.middleName personal.lastName user";

const employeeName = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.middleName, employee?.personal?.lastName].filter(Boolean).join(" ") ||
  employee?.user?.name ||
  employee?.employeeId ||
  "Employee";

const view = (request) => ({
  ...request,
  employee:
    request.employee && typeof request.employee === "object" && request.employee.employeeId !== undefined
      ? {
          _id: request.employee._id,
          employeeId: request.employee.employeeId,
          department: request.employee.department,
          name: employeeName(request.employee),
        }
      : request.employee,
});

// Approved leave of an employee on `date` (IST), or null.
const leaveOn = async (employeeId, date, session = null) => {
  const leaves = await LeaveRequest.find({
    employee: employeeId,
    status: "Approved",
    startDate: { $lte: new Date(`${date}T23:59:59.999+05:30`) },
    endDate: { $gte: new Date(`${date}T00:00:00+05:30`) },
  })
    .select("leaveType startDate endDate dayType halfDaySession")
    .session(session)
    .lean();
  return leaveDaysByDate(leaves, date, date).get(date) || null;
};

// POST /attendance/regularisations
export const createRegularisation = async (employee, body, userId) => {
  const date = typeof body?.date === "string" ? body.date.trim() : "";
  const record = date ? await Attendance.findOne({ employee: employee._id, date }).lean() : null;

  let values;
  if (body?.type === "full_day") {
    values = validateFullDayRequest(body, { today: todayStr(), joiningDate: dateOf(employee.joiningDate), record });
  } else {
    if (body?.type !== undefined && body.type !== "times") throw httpError(400, "Invalid request type.");
    const isNightShift = Boolean(
      record?.shiftSnapshot ? record.shiftSnapshot.isNightShift : (await loadShiftForEmployee(employee)).isNightShift
    );
    values = {
      type: "times",
      ...validateRegularisationInput(body, {
        today: todayStr(),
        joiningDate: dateOf(employee.joiningDate),
        isNightShift,
      }),
    };
  }

  try {
    const request = await AttendanceRegularisation.create({
      ...values,
      employee: employee._id,
      requestedBy: userId,
    });
    return request.toObject();
  } catch (error) {
    if (error.code === 11000) {
      throw httpError(409, "You already have a pending request for this day. Cancel it to send a new one.", {
        date: "A request for this day is already pending.",
      });
    }
    throw error;
  }
};

// GET /attendance/regularisations/me?status=
export const listMyRegularisations = async (employee, query = {}) => {
  const filter = { employee: employee._id };
  if (query.status) {
    if (!["Pending", "Approved", "Rejected", "Cancelled"].includes(query.status)) throw httpError(400, "Invalid status.");
    filter.status = query.status;
  }
  return AttendanceRegularisation.find(filter).sort({ createdAt: -1 }).limit(100).lean();
};

// PATCH /attendance/regularisations/:id/cancel
export const cancelRegularisation = async (employee, id) => {
  if (!isId(id)) throw httpError(400, "Invalid request.");
  const request = await AttendanceRegularisation.findOneAndUpdate(
    { _id: id, employee: employee._id, status: "Pending" },
    { $set: { status: "Cancelled" } },
    { returnDocument: "after" }
  ).lean();
  if (request) return request;
  const exists = await AttendanceRegularisation.exists({ _id: id, employee: employee._id });
  throw exists ? httpError(409, "Only pending requests can be cancelled.") : httpError(404, "Request not found.");
};

// Reviewer scope: orgWide = everyone; subordinateIds = the reviewer's
// direct and indirect reports (also for org-wide reviewers, who need them
// for an HR colleague's request).
const reviewScope = async (user, reviewerEmployee) => {
  const permissions = await getUserPermissionCodes(user._id, { user });
  const subordinateIds = reviewerEmployee ? await getSubordinateIds(reviewerEmployee._id) : [];
  if (permissions.includes("attendance.org.read")) return { orgWide: true, subordinateIds };
  if (!reviewerEmployee) throw httpError(403, "Employee profile not found. Please contact HR.");
  return { orgWide: false, subordinateIds };
};

// Who asked, for the HR requester rule: an HR user (organisation-wide
// attendance) and whether someone in their manager chain can review
// corrections (chainHasReviewer); if nobody can, it escalates to HR.
// By employee id.
export const requesterContexts = async (employeeIds, session = null) => {
  const ids = [...new Set(employeeIds.filter(Boolean).map(String))];
  const contexts = new Map();
  if (!ids.length) return contexts;
  const employees = await Employee.find({ _id: { $in: ids } }).select("user").session(session).lean();
  for (const employee of employees) {
    const permissions = employee.user ? await getUserPermissionCodes(employee.user) : [];
    const requesterIsHr = permissions.includes("attendance.org.read");
    contexts.set(String(employee._id), {
      requesterIsHr,
      // Only an HR requester's rule depends on the chain.
      requesterHasManager: requesterIsHr
        ? await chainHasReviewer(employee._id, "attendance.regularisation.review", { session })
        : false,
    });
  }
  return contexts;
};

// GET /attendance/regularisations?status=Pending
export const listRegularisationsForReview = async (user, reviewerEmployee, query = {}) => {
  const status = query.status || "Pending";
  if (!["Pending", "Approved", "Rejected", "Cancelled"].includes(status)) throw httpError(400, "Invalid status.");

  const { orgWide, subordinateIds } = await reviewScope(user, reviewerEmployee);
  const filter = { status };
  if (!orgWide) filter.employee = { $in: subordinateIds };
  else if (reviewerEmployee) filter.employee = { $ne: reviewerEmployee._id };

  const found = await AttendanceRegularisation.find(filter)
    .sort(status === "Pending" ? { date: 1 } : { reviewedAt: -1 })
    .limit(200)
    .populate({ path: "employee", select: EMPLOYEE_FIELDS, populate: { path: "user", select: "name" } })
    .lean();

  // Only what this reviewer may act on: Full-day requests are HR's, and an
  // HR colleague's request is their manager's (regularisationRules.js).
  const contexts = await requesterContexts(found.map((request) => request.employee?._id));
  const reviewer = { isHr: orgWide, reviewerEmployeeId: reviewerEmployee?._id || null, orgWide, subordinateIds };
  const requests = found.filter((request) =>
    canReviewRequest(request, { ...reviewer, ...contexts.get(String(request.employee?._id)) })
  );

  // What the day holds now, for comparison.
  const current = requests.length
    ? await Attendance.find({
        $or: requests.map((request) => ({ employee: request.employee?._id, date: request.date })),
      })
        .select("employee date checkInAt checkOutAt workingMinutes status flags")
        .lean()
    : [];
  const byKey = new Map(current.map((record) => [`${record.employee}|${record.date}`, record]));

  return requests.map((request) => ({
    ...view(request),
    current: byKey.get(`${request.employee?._id}|${request.date}`) || null,
  }));
};

// Write an approved "times" request to its day: recompute the record by
// its shift (or create it), keep what it held in request.previous and
// link both. Sets request.previous and request.attendance; the caller
// saves the request.
const applyTimes = async (request, session) => {
  const employee = await Employee.findById(request.employee).session(session);
  if (!employee) throw httpError(404, "Employee not found.");

  // One at a time: this runs inside a transaction.
  const record = await Attendance.findOne({ employee: employee._id, date: request.date }).session(session);
  const calendar = await loadEmployeeCalendar(employee, { from: request.date, to: request.date, session });
  const leave = await leaveOn(employee._id, request.date, session);

  const shift = record?.shiftSnapshot || (await loadShiftForEmployee(employee, session));
  const fields = regularisedFields({
    record,
    checkInAt: request.checkInAt,
    checkOutAt: request.checkOutAt,
    shift,
    offDay: offDayReason(calendar, request.date, leave),
    date: request.date,
    leave,
  });

  request.previous = record
    ? {
        existed: true,
        checkInAt: record.checkInAt,
        checkOutAt: record.checkOutAt,
        workingMinutes: record.workingMinutes,
        status: record.status,
        isLate: record.isLate,
        flags: [...(record.flags || [])],
      }
    : { existed: false };

  let saved;
  if (record) {
    Object.assign(record, fields, { regularisation: request._id });
    saved = await record.save({ session });
  } else {
    [saved] = await Attendance.create(
      [
        {
          ...fields,
          employee: employee._id,
          date: request.date,
          shift: shift._id || null,
          shiftSnapshot: shiftSnapshot(shift),
          regularisation: request._id,
        },
      ],
      { session }
    );
  }
  request.attendance = saved._id;
};

// POST /attendance/manual-entries { employee, date, checkIn, checkOut, reason }
// HR enters a day's times for an employee (attendance.manual_entry): a
// "times" regularisation with source "hr", approved at once by the person
// entering it, so the day keeps the same audit trail (request.previous).
// Not for one's own attendance; not while the employee has a pending
// request for that day (review that instead). Up to
// MANUAL_ENTRY_WINDOW_DAYS back, today included once its times are past.
export const createManualEntry = async (user, hrEmployee, body = {}) => {
  const employeeId = body?.employee;
  if (!isId(employeeId)) throw httpError(400, "Select the employee.", { employee: "Select the employee." });
  if (hrEmployee && String(hrEmployee._id) === String(employeeId)) {
    throw httpError(403, "You can't enter your own attendance. Send a regularisation request instead.");
  }

  const employee = await Employee.findById(employeeId).lean();
  if (!employee) throw httpError(404, "Employee not found.");

  const date = typeof body.date === "string" ? body.date.trim() : "";
  const record = date ? await Attendance.findOne({ employee: employee._id, date }).lean() : null;
  const isNightShift = Boolean(
    record?.shiftSnapshot ? record.shiftSnapshot.isNightShift : (await loadShiftForEmployee(employee)).isNightShift
  );
  const now = new Date();
  const values = validateRegularisationInput(body, {
    today: todayStr(now),
    joiningDate: dateOf(employee.joiningDate),
    isNightShift,
    windowDays: MANUAL_ENTRY_WINDOW_DAYS,
    now,
    byHr: true,
  });
  const exitDate = employee.employment?.exitDate || null;
  if (exitDate && values.date >= exitDate) {
    throw httpError(400, `The employee left on ${exitDate}; enter days before that.`, { date: "After the employee's exit." });
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const pending = await AttendanceRegularisation.exists({ employee: employee._id, date: values.date, status: "Pending" }).session(
        session
      );
      if (pending) {
        throw httpError(409, "The employee has a pending request for this day. Review it instead.", {
          date: "A request for this day is pending.",
        });
      }

      const [request] = await AttendanceRegularisation.create(
        [
          {
            ...values,
            type: "times",
            source: "hr",
            employee: employee._id,
            requestedBy: user._id,
            status: "Approved",
            reviewedBy: user._id,
            reviewedAt: now,
            reviewNote: "Entered by HR.",
          },
        ],
        { session }
      );
      await applyTimes(request, session);
      await request.save({ session });
      // In a locked payroll month: paid in the next run (carry-over).
      await recordLockedChange({ employee: employee._id, dates: [request.date], source: "manual_entry", sourceId: request._id, reason: request.reason || "Entered by HR", by: user._id }, session);
      result = request.toObject();
    });
  } finally {
    await session.endSession();
  }
  return result;
};

// PATCH /attendance/regularisations/:id/review { status, note }
export const reviewRegularisation = async (id, body, user, reviewerEmployee) => {
  if (!isId(id)) throw httpError(400, "Invalid request.");
  const status = body?.status;
  if (!["Approved", "Rejected"].includes(status)) throw httpError(400, "Status must be Approved or Rejected.");
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  if (note.length > 1000) throw httpError(400, "Note must not exceed 1000 characters.");
  if (status === "Rejected" && !note) throw httpError(400, "Give a reason for rejecting.", { note: "Give a reason for rejecting." });

  const scope = await reviewScope(user, reviewerEmployee);

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const request = await AttendanceRegularisation.findById(id).session(session);
      if (!request) throw httpError(404, "Request not found.");

      const requester = (await requesterContexts([request.employee], session)).get(String(request.employee)) || {};
      if (request.type === "full_day") {
        assertCanReviewFullDay({
          isHr: scope.orgWide,
          requestEmployeeId: request.employee,
          reviewerEmployeeId: reviewerEmployee?._id || null,
          subordinateIds: scope.subordinateIds,
          ...requester,
        });
      } else {
        assertCanReviewRegularisation({
          requestEmployeeId: request.employee,
          reviewerEmployeeId: reviewerEmployee?._id || null,
          ...scope,
          ...requester,
        });
      }
      if (request.status !== "Pending") throw httpError(409, "Only pending requests can be reviewed.");

      request.status = status;
      request.reviewedBy = user._id;
      request.reviewedAt = new Date();
      request.reviewNote = note;

      if (status === "Approved" && request.type === "full_day") {
        // Half day -> Full day; the times stay. request.previous keeps the
        // Half day for the audit trail.
        const record = await Attendance.findOne({ employee: request.employee, date: request.date }).session(session);
        const fields = fullDayFields(record);
        request.previous = {
          existed: true,
          checkInAt: record.checkInAt,
          checkOutAt: record.checkOutAt,
          workingMinutes: record.workingMinutes,
          status: record.status,
          isLate: record.isLate,
          flags: [...(record.flags || [])],
        };
        Object.assign(record, fields, { regularisation: request._id });
        await record.save({ session });
        request.attendance = record._id;
      } else if (status === "Approved") {
        await applyTimes(request, session);
      }

      await request.save({ session });
      if (status === "Approved") {
        // In a locked payroll month: paid in the next run (carry-over).
        await recordLockedChange({ employee: request.employee, dates: [request.date], source: "regularisation", sourceId: request._id, reason: request.reason || "Regularised", by: user._id }, session);
      }
      result = request.toObject();
    });
  } finally {
    await session.endSession();
  }
  return result;
};
