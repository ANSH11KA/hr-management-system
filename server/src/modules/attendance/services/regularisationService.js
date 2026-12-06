import mongoose from "mongoose";

import Attendance from "../models/Attendance.js";
import AttendanceRegularisation from "../models/AttendanceRegularisation.js";
import Employee from "../../employees/models/Employee.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import { getSubordinateIds } from "../../leave/services/leaveService.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";
import { todayStr } from "../../../shared/utils/time.js";
import { leaveDaysByDate, offDayReason } from "./attendanceDays.js";
import {
  assertCanReviewFullDay,
  assertCanReviewRegularisation,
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

const isHr = (user) => user?.role === "hr" || (user?.roles || []).some((role) => role?.code === "hr" && role.isActive !== false);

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
    { new: true }
  ).lean();
  if (request) return request;
  const exists = await AttendanceRegularisation.exists({ _id: id, employee: employee._id });
  throw exists ? httpError(409, "Only pending requests can be cancelled.") : httpError(404, "Request not found.");
};

// Reviewer scope: null = everyone, else the list of employee ids.
const reviewScope = async (user, reviewerEmployee) => {
  const permissions = await getUserPermissionCodes(user._id, { user });
  if (permissions.includes("attendance.org.read")) return { orgWide: true, subordinateIds: [] };
  if (!reviewerEmployee) throw httpError(403, "Employee profile not found. Please contact HR.");
  return { orgWide: false, subordinateIds: await getSubordinateIds(reviewerEmployee._id) };
};

// GET /attendance/regularisations?status=Pending
export const listRegularisationsForReview = async (user, reviewerEmployee, query = {}) => {
  const status = query.status || "Pending";
  if (!["Pending", "Approved", "Rejected", "Cancelled"].includes(status)) throw httpError(400, "Invalid status.");

  const { orgWide, subordinateIds } = await reviewScope(user, reviewerEmployee);
  const filter = { status };
  if (!orgWide) filter.employee = { $in: subordinateIds };
  else if (reviewerEmployee) filter.employee = { $ne: reviewerEmployee._id };
  if (!isHr(user)) filter.type = { $ne: "full_day" };

  const requests = await AttendanceRegularisation.find(filter)
    .sort(status === "Pending" ? { date: 1 } : { reviewedAt: -1 })
    .limit(200)
    .populate({ path: "employee", select: EMPLOYEE_FIELDS, populate: { path: "user", select: "name" } })
    .lean();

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

      if (request.type === "full_day") {
        assertCanReviewFullDay({ isHr: isHr(user), requestEmployeeId: request.employee, reviewerEmployeeId: reviewerEmployee?._id || null });
      } else {
        assertCanReviewRegularisation({
          requestEmployeeId: request.employee,
          reviewerEmployeeId: reviewerEmployee?._id || null,
          ...scope,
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
        const employee = await Employee.findById(request.employee).session(session);
        if (!employee) throw httpError(404, "Employee not found.");

        const [record, calendar, leave] = await Promise.all([
          Attendance.findOne({ employee: employee._id, date: request.date }).session(session),
          loadEmployeeCalendar(employee, { from: request.date, to: request.date, session }),
          leaveOn(employee._id, request.date, session),
        ]);

        const shift = record?.shiftSnapshot || (await loadShiftForEmployee(employee, session));
        const fields = regularisedFields({
          record,
          checkInAt: request.checkInAt,
          checkOutAt: request.checkOutAt,
          shift,
          offDay: offDayReason(calendar, request.date, leave),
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
      }

      await request.save({ session });
      result = request.toObject();
    });
  } finally {
    await session.endSession();
  }
  return result;
};
