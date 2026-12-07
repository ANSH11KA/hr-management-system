// Records an approved attendance or leave change that falls in a locked
// payroll month (models/PayrollCarryOver.js). Called by the attendance and
// leave services inside their transaction, after the change is approved,
// so the record and the change are saved together. Months that aren't
// locked are ignored.
import Employee from "../../employees/models/Employee.js";
import PayrollCarryOver from "../models/PayrollCarryOver.js";
import { todayStr } from "../../../shared/utils/time.js";
import { payrollLock } from "./payrollLock.js";

// Every date from..to (YYYY-MM-DD), inclusive.
export const datesBetween = (from, to) => {
  const out = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
};

// Leave dates (Date in IST) as YYYY-MM-DD.
export const leaveDates = (leave) => datesBetween(todayStr(new Date(leave.startDate)), todayStr(new Date(leave.endDate)));

export const recordLockedChange = async ({ employee, dates = [], source, sourceId = null, reason = "", by = null }, session = null) => {
  const byMonth = new Map();
  for (const date of dates) {
    const month = String(date).slice(0, 7);
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(date);
  }
  if (!byMonth.size) return [];
  const doc = await Employee.findById(employee).select("company").session(session).lean();
  if (!doc?.company) return [];
  const records = [];
  for (const [month, list] of byMonth) {
    if (!(await payrollLock.isMonthLocked(doc.company, month))) continue;
    records.push({ company: doc.company, employee: doc._id, month, dates: [...new Set(list)].sort(), source, sourceId, reason: String(reason || "").slice(0, 300), by });
  }
  if (!records.length) return [];
  return PayrollCarryOver.create(records, { session, ordered: true });
};
