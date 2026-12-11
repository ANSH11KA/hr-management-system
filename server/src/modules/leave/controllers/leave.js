
import mongoose from "mongoose";

import {
  createLeaveRequest,
  getMyLeaves,
  getLeaves,
  getSubordinateIds,
  decideLeave,
  overrideLeaveDecision,
  cancelLeaveRequest,
  previewLeaveRequest,
  reviewsLeaveOrgWide,
} from "../services/leaveService.js";

import { wrap } from "../../../shared/utils/wrap.js";

const VALID_STATUSES = [
  "Pending",
  "Approved",
  "Rejected",
  "Cancelled",
];

// Convert YYYY-MM-DD into India-local day boundaries.
const parseLocalDate = (value, endOfDay = false) => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);

  const check = new Date(Date.UTC(year, month - 1, day));

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return new Date(
    `${value}T${
      endOfDay ? "23:59:59.999" : "00:00:00.000"
    }+05:30`
  );
};

// Reviewer scope from permissions (routes set req.permissions):
// leave.review with leave.org.read reviews everyone ("hr" in the review
// history), otherwise direct and indirect reports ("manager").
const scopeRole = (req) => (reviewsLeaveOrgWide(req.permissions || []) ? "hr" : "manager");

// Return known service errors as HTTP responses.
// Unknown errors are forwarded to the central error handler.
const handleServiceError = (res, error) => {
  if (error.statusCode) {
    return res.status(error.statusCode).json({
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    });
  }

  throw error;
};

// Employee applies for leave.
export const applyLeave = wrap(async (req, res) => {
  const {
    leaveType,
    startDate,
    endDate,
    reason,
    dayType = "FullDay",
    halfDaySession = null,
  } = req.body;

  // The leave type is checked by the service (active LeaveType codes).
  if (!["FullDay", "HalfDay"].includes(dayType)) {
    return res.status(400).json({
      message: "Invalid leave duration.",
    });
  }

  if (
    dayType === "HalfDay" &&
    !["FirstHalf", "SecondHalf"].includes(halfDaySession)
  ) {
    return res.status(400).json({
      message:
        "Select FirstHalf or SecondHalf for half-day leave.",
    });
  }

  if (dayType === "FullDay" && halfDaySession) {
    return res.status(400).json({
      message:
        "Half-day session is not allowed for full-day leave.",
    });
  }

  const start = parseLocalDate(startDate);
  const end = parseLocalDate(endDate, true);

  if (!start || !end) {
    return res.status(400).json({
      message:
        "Enter valid start and end dates in YYYY-MM-DD format.",
    });
  }

  if (end < start) {
    return res.status(400).json({
      message: "End date cannot be earlier than start date.",
    });
  }

  if (dayType === "HalfDay" && startDate !== endDate) {
    return res.status(400).json({
      message:
        "Half-day leave must have the same start and end date.",
    });
  }

  if (
    typeof reason !== "string" ||
    !reason.trim()
  ) {
    return res.status(400).json({
      message: "Leave reason is required.",
    });
  }

  if (reason.trim().length > 500) {
    return res.status(400).json({
      message:
        "Leave reason cannot exceed 500 characters.",
    });
  }

  try {
    const leave = await createLeaveRequest({
      employeeId: req.employee._id,
      leaveType,
      startDate: start,
      endDate: end,
      reason: reason.trim(),
      dayType,
      halfDaySession:
        dayType === "HalfDay" ? halfDaySession : null,
    });

    return res.status(201).json({
      message: "Leave request submitted successfully.",
      leave,
    });
  } catch (error) {
    return handleServiceError(res, error);
  }
});

// What a request would cost now (paid days and LOP), before applying.
// GET /leaves/preview?leaveType=EL&startDate=&endDate=&dayType=
export const previewLeave = wrap(async (req, res) => {
  const { leaveType, startDate, endDate, dayType = "FullDay" } = req.query;
  if (!["FullDay", "HalfDay"].includes(dayType)) {
    return res.status(400).json({ message: "Invalid leave duration." });
  }
  const start = parseLocalDate(startDate);
  const end = parseLocalDate(dayType === "HalfDay" ? startDate : endDate, true);
  if (!start || !end || end < start) {
    return res.status(400).json({ message: "Enter valid start and end dates in YYYY-MM-DD format." });
  }
  try {
    return res.json(await previewLeaveRequest({ employeeId: req.employee._id, leaveType, startDate: start, endDate: end, dayType }));
  } catch (error) {
    return handleServiceError(res, error);
  }
});

// Employee views their own leave requests.
export const myLeaves = wrap(async (req, res) => {
  const leaves = await getMyLeaves(req.employee._id);

  return res.json(leaves);
});

// leave.org.read: all leaves; leave.team.read: the reporting hierarchy.
export const listLeaves = wrap(async (req, res) => {
  const filter = {};

  const { status, employeeId } = req.query;

  if (status) {
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        message: "Invalid leave status.",
      });
    }

    filter.status = status;
  }

  if (employeeId && !mongoose.isValidObjectId(employeeId)) {
    return res.status(400).json({
      message: "Invalid employee ID.",
    });
  }

  // ?awaiting=me: requests whose current approval stage waits for me
  // (approval chain), whoever's they are.
  if (req.query.awaiting === "me") {
    filter.status = "Pending";
    filter.currentApprovers = req.user._id;
    if (employeeId) filter.employee = employeeId;
    return res.json(await getLeaves(filter));
  }

  if (scopeRole(req) === "manager") {
    if (!req.employee) {
      return res.status(403).json({
        message: "Employee profile not found. Please contact HR.",
      });
    }

    const subordinateIds = await getSubordinateIds(
      req.employee._id
    );

    // Their reports' requests, and any waiting for them at a stage of an
    // approval chain (e.g. as functional manager).
    if (employeeId) {
      if (subordinateIds.some((id) => String(id) === String(employeeId))) {
        filter.employee = employeeId;
      } else {
        filter.employee = employeeId;
        filter.currentApprovers = req.user._id;
      }
    } else {
      filter.$or = [{ employee: { $in: subordinateIds } }, { currentApprovers: req.user._id }];
    }
  } else if (employeeId) {
    filter.employee = employeeId;
  }

  const leaves = await getLeaves(filter);

  return res.json(leaves);
});

// Admin approves or rejects a leave request.
export const decide = wrap(async (req, res) => {
  const { id } = req.params;

  const {
    status,
    reviewNote = "",
  } = req.body;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      message: "Invalid leave request ID.",
    });
  }

  if (!["Approved", "Rejected"].includes(status)) {
    return res.status(400).json({
      message: "Status must be Approved or Rejected.",
    });
  }

  if (
    typeof reviewNote !== "string" ||
    reviewNote.length > 1000
  ) {
    return res.status(400).json({
      message:
        "Review note must be a string of at most 1000 characters.",
    });
  }

  try {
const updatedLeave = await decideLeave({
  id,
  status,
  reviewNote: reviewNote.trim(),
  userId: req.user._id,
  reviewerRole: scopeRole(req),
  managerEmployeeId: req.employee?._id || null,
  reviewerEmployeeId: req.employee?._id || null,
});

    return res.json({
      message: `Leave request ${status.toLowerCase()} successfully.`,
      leave: updatedLeave,
    });
    } catch (error) {
    return handleServiceError(res, error);
  }
});

// HR overrides an already approved or rejected leave decision.
export const overrideLeave = wrap(async (req, res) => {
  const { id } = req.params;
  const { status, reason } = req.body;

  // The route requires leave.override.
  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      message: "Invalid leave request ID.",
    });
  }

  if (!["Approved", "Rejected"].includes(status)) {
    return res.status(400).json({
      message: "Status must be Approved or Rejected.",
    });
  }

  if (
    typeof reason !== "string" ||
    !reason.trim()
  ) {
    return res.status(400).json({
      message: "An override reason is required.",
    });
  }

  if (reason.trim().length > 1000) {
    return res.status(400).json({
      message: "Override reason cannot exceed 1000 characters.",
    });
  }

  try {
    const updatedLeave = await overrideLeaveDecision({
      id,
      status,
      reason: reason.trim(),
      userId: req.user._id,
      reviewerRole: "hr",
      reviewerEmployeeId: req.employee?._id || null,
    });

    return res.json({
      message: `Leave decision overridden to ${status.toLowerCase()} successfully.`,
      leave: updatedLeave,
    });
  } catch (error) {
    return handleServiceError(res, error);
  }
});

// Employee cancels their own leave: pending, or approved before it starts.
export const cancelLeave = wrap(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      message: "Invalid leave request ID.",
    });
  }

  try {
    const leave = await cancelLeaveRequest(
      id,
      req.employee._id,
      req.user._id
    );

    return res.json({
      message: "Leave request cancelled successfully.",
      leave,
    });
  } catch (error) {
    return handleServiceError(res, error);
  }
});
