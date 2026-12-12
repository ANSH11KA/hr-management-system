// Awards: give, change, withdraw (award.manage) and read (everyone signed
// in). One active award per type and period; every change is written to
// AwardAudit in the same transaction; the winner gets a bell notification.
import mongoose from "mongoose";

import Award from "../models/Award.js";
import AwardAudit from "../models/AwardAudit.js";
import Employee from "../../employees/models/Employee.js";
import User from "../../users/models/User.js";
import { employeeName } from "../../employees/services/audienceEmployees.js";
import { notify } from "../../notifications/services/notify.js";
import { logger } from "../../../shared/utils/logger.js";
import { todayStr } from "../../../shared/utils/time.js";
import { badRequest, objectId, oneOf, text } from "../../../shared/validation/inputs.js";
import { AWARD_TYPES, AWARD_TYPE_LABELS, WITHDRAW_REASON_MAX, parseAward, periodOf } from "./awardRules.js";
import { ACTIVE_STATUSES } from "./celebrationService.js";

const httpError = (status, message) => Object.assign(new Error(message), { status });
const EMPLOYEE_FIELDS = "personal.firstName personal.lastName designation department employeeId employmentStatus user profilePicture.filename";

// Never the photo's file name: only whether there is one (the photo comes
// through GET /celebrations/photo/:employeeId).
const who = (e) => (e ? { _id: String(e._id), name: employeeName(e), designation: e.designation || "", department: e.department || "", hasPhoto: Boolean(e.profilePicture?.filename) } : null);

export const awardView = (a, { manage = false } = {}) => ({
  _id: String(a._id),
  type: a.type,
  typeLabel: AWARD_TYPE_LABELS[a.type],
  periodKey: a.periodKey,
  periodStart: a.periodStart,
  periodEnd: a.periodEnd,
  periodLabel: a.periodLabel,
  reason: a.reason,
  employee: who(a.employee),
  givenAt: a.createdAt,
  givenBy: a.givenBy?.name || "",
  ...(manage
    ? {
        status: a.status,
        updatedAt: a.updatedAt,
        withdrawnAt: a.withdrawnAt,
        withdrawnBy: a.withdrawnBy?.name || "",
        withdrawReason: a.withdrawReason || "",
      }
    : {}),
});

const duplicateMessage = (type, periodLabel) => `There is already an ${AWARD_TYPE_LABELS[type]} for ${periodLabel}. Change or withdraw that one first.`;

const activeEmployee = async (id) => {
  const employee = await Employee.findById(id).select(EMPLOYEE_FIELDS).lean();
  if (!employee) throw httpError(404, "Employee not found.");
  if (!ACTIVE_STATUSES.includes(employee.employmentStatus)) throw httpError(400, "Awards can only go to active employees.");
  return employee;
};

const assertFree = async (type, periodKey, periodLabel, exceptId = null) => {
  const clash = await Award.exists({ type, periodKey, status: "active", ...(exceptId ? { _id: { $ne: exceptId } } : {}) });
  if (clash) throw httpError(409, duplicateMessage(type, periodLabel));
};

const inTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    if (error?.code === 11000) throw httpError(409, "There is already an award of this type for this period.");
    throw error;
  } finally {
    await session.endSession();
  }
};

const tellWinner = async (employee, award) => {
  if (!employee?.user) return;
  try {
    await notify([
      {
        recipient: employee.user,
        recipientRole: "user",
        type: "AWARD_GIVEN",
        title: `You are ${AWARD_TYPE_LABELS[award.type]}`,
        message: `${award.periodLabel}: ${award.reason}`,
        link: "/profile",
        employee: employee._id,
      },
    ]);
  } catch (error) {
    logger.error("Award notification failed", { error, award: String(award._id) });
  }
};

// The employee's account name is the fallback when the record has no
// first or last name (employeeName).
const populated = (query) =>
  query.populate({ path: "employee", select: EMPLOYEE_FIELDS, populate: { path: "user", select: "name" } }).populate("givenBy", "name").populate("withdrawnBy", "name");

export const giveAward = async ({ body, user, today = todayStr() }) => {
  const input = parseAward(body, { today });
  const employee = await activeEmployee(input.employee);
  const period = periodOf(input.type, input.date);
  await assertFree(input.type, period.periodKey, period.periodLabel);
  const award = await inTransaction(async (session) => {
    const [created] = await Award.create([{ employee: employee._id, type: input.type, ...period, reason: input.reason, givenBy: user._id }], { session });
    await AwardAudit.create(
      [{ award: created._id, action: "given", performedBy: user._id, details: { employee: String(employee._id), type: input.type, periodKey: period.periodKey, reason: input.reason } }],
      { session }
    );
    return created;
  });
  await tellWinner(employee, award);
  return awardView(await populated(Award.findById(award._id)).lean(), { manage: true });
};

const loadActive = async (id) => {
  const awardId = objectId(id, { label: "Award", required: true });
  const award = await Award.findById(awardId);
  if (!award) throw httpError(404, "Award not found.");
  if (award.status !== "active") throw httpError(409, "This award was withdrawn and can't be changed.");
  return award;
};

export const updateAward = async ({ id, body, user, today = todayStr() }) => {
  const award = await loadActive(id);
  const input = parseAward(body, { partial: true, today });
  const next = { employee: String(award.employee), type: award.type, reason: award.reason, periodKey: award.periodKey };
  let employee = null;
  if (input.employee && input.employee !== next.employee) {
    employee = await activeEmployee(input.employee);
    next.employee = String(employee._id);
  }
  if (input.type) next.type = input.type;
  if (input.reason) next.reason = input.reason;
  const period = input.type || input.date ? periodOf(next.type, input.date || award.periodStart) : null;
  if (period) next.periodKey = period.periodKey;

  const before = {};
  const after = {};
  for (const key of ["employee", "type", "periodKey", "reason"]) {
    const old = key === "employee" ? String(award.employee) : award[key];
    if (next[key] !== old) {
      before[key] = old;
      after[key] = next[key];
    }
  }
  if (!Object.keys(after).length) throw badRequest("Nothing changed.");
  if (after.type || after.periodKey) await assertFree(next.type, next.periodKey, period?.periodLabel || award.periodLabel, award._id);

  await inTransaction(async (session) => {
    award.employee = next.employee;
    award.type = next.type;
    award.reason = next.reason;
    if (period) Object.assign(award, period);
    award.updatedBy = user._id;
    await award.save({ session });
    await AwardAudit.create([{ award: award._id, action: "updated", performedBy: user._id, details: { before, after } }], { session });
  });
  if (employee) await tellWinner(employee, award);
  return awardView(await populated(Award.findById(award._id)).lean(), { manage: true });
};

export const withdrawAward = async ({ id, body = {}, user }) => {
  const award = await loadActive(id);
  const reason = text(body.reason, { label: "Reason", max: WITHDRAW_REASON_MAX }) || "";
  await inTransaction(async (session) => {
    award.status = "withdrawn";
    award.withdrawnAt = new Date();
    award.withdrawnBy = user._id;
    award.withdrawReason = reason;
    await award.save({ session });
    await AwardAudit.create([{ award: award._id, action: "withdrawn", performedBy: user._id, reason }], { session });
  });
  return awardView(await populated(Award.findById(award._id)).lean(), { manage: true });
};

// The awards whose period includes today (the Recognition card).
export const currentAwards = async ({ today = todayStr() } = {}) => {
  const rows = await populated(Award.find({ status: "active", periodStart: { $lte: today }, periodEnd: { $gte: today } })).lean();
  const order = { year: 0, month: 1, week: 2 };
  return { today, awards: rows.sort((a, b) => order[a.type] - order[b.type]).map((a) => awardView(a)) };
};

// One employee's awards (Profile), newest first; withdrawn ones left out.
export const employeeAwards = async ({ employeeId }) => {
  const id = objectId(employeeId, { label: "Employee", required: true });
  const rows = await populated(Award.find({ employee: id, status: "active" }).sort({ periodStart: -1 }).limit(100)).lean();
  return { awards: rows.map((a) => awardView(a)) };
};

// Past awards (the Celebrations page): active awards whose period has
// ended, newest first. limit: 1-100 (default 5).
export const pastAwards = async ({ query = {}, today = todayStr() } = {}) => {
  const limitText = query.limit === undefined || query.limit === "" ? "5" : String(query.limit);
  if (!/^\d{1,3}$/.test(limitText) || Number(limitText) < 1 || Number(limitText) > 100) throw badRequest("Limit must be from 1 to 100.");
  const filter = { status: "active", periodEnd: { $lt: today } };
  const [rows, total] = [await populated(Award.find(filter).sort({ periodEnd: -1, type: 1 }).limit(Number(limitText))).lean(), await Award.countDocuments(filter)];
  return { total, awards: rows.map((a) => awardView(a)) };
};

// The Awards page (award.manage): every award of a year, withdrawn too.
export const manageAwards = async ({ query = {}, today = todayStr() }) => {
  const yearText = query.year === undefined || query.year === "" ? today.slice(0, 4) : String(query.year);
  if (!/^\d{4}$/.test(yearText)) throw badRequest("Year must be a four-digit year.");
  const type = oneOf(query.type || undefined, AWARD_TYPES, { label: "Award" });
  const status = oneOf(query.status || undefined, ["active", "withdrawn"], { label: "Status" });
  const filter = { periodEnd: { $gte: `${yearText}-01-01` }, periodStart: { $lte: `${yearText}-12-31` } };
  if (type) filter.type = type;
  if (status) filter.status = status;
  const rows = await populated(Award.find(filter).sort({ periodStart: -1, type: 1 }).limit(500)).lean();
  return { year: yearText, awards: rows.map((a) => awardView(a, { manage: true })) };
};

// Active employees, by name: who an award can go to.
export const awardCandidates = async () => {
  const rows = await Employee.find({ employmentStatus: { $in: ACTIVE_STATUSES } }).select("personal.firstName personal.lastName designation department employeeId").lean();
  return { employees: rows.map((e) => ({ ...who(e), employeeId: e.employeeId })).sort((a, b) => a.name.localeCompare(b.name)) };
};

export const awardHistory = async ({ id }) => {
  const awardId = objectId(id, { label: "Award", required: true });
  if (!(await Award.exists({ _id: awardId }))) throw httpError(404, "Award not found.");
  const rows = await AwardAudit.find({ award: awardId }).sort({ performedAt: 1 }).lean();
  const ids = new Set();
  rows.forEach((r) => {
    ids.add(String(r.performedBy));
    for (const side of ["before", "after"]) if (r.details?.[side]?.employee) ids.add(String(r.details[side].employee));
    if (r.details?.employee) ids.add(String(r.details.employee));
  });
  const [users, employees] = await Promise.all([
    User.find({ _id: { $in: [...ids] } }, { name: 1 }).lean(),
    Employee.find({ _id: { $in: [...ids] } }).select(EMPLOYEE_FIELDS).lean(),
  ]);
  const userName = new Map(users.map((u) => [String(u._id), u.name]));
  const empName = new Map(employees.map((e) => [String(e._id), employeeName(e)]));
  const named = (obj) => (obj?.employee ? { ...obj, employee: empName.get(String(obj.employee)) || "Employee" } : obj);
  return {
    history: rows.map((r) => ({
      action: r.action,
      performedAt: r.performedAt,
      performedBy: userName.get(String(r.performedBy)) || "",
      reason: r.reason || "",
      details: r.details ? { ...named(r.details), ...(r.details.before ? { before: named(r.details.before), after: named(r.details.after) } : {}) } : null,
    })),
  };
};
