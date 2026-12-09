// Home dashboard (docs/HOME_DASHBOARD.md): the pure part. Counts for one
// day, present per department, the working-day series and what counts as
// an important task. No database access; overview.js loads the inputs.

import { todayStr } from "../../../shared/utils/time.js";

export const PRESENT_STATUSES =Object.freeze(["Present", "Half Day", "Late"]);
export const IMPORTANT_PRIORITIES = Object.freeze(["High", "Urgent"]);
export const PRESENT_DAYS = 7;
export const HOURS_DAYS = 6;

const sameId = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);
// todayStr reuses one formatter; building one per call made the
// organisation overview take ~0.8 s for 2,000 employees.
const istDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : todayStr(date);
};

// An attendance record that counts as present: checked in, with a present status.
export const isPresentRecord = (record) => Boolean(record?.checkInAt) && PRESENT_STATUSES.includes(record.status);

// Employees expected on `date`: joined on or before it, not exited before it.
export const expectedOn = (employees, date) =>
  employees.filter((employee) => {
    const joined = istDate(employee.joiningDate);
    if (joined && joined > date) return false;
    const exited = employee.exitDate ? String(employee.exitDate).slice(0, 10) : null;
    return !(exited && exited < date);
  });

// The day's numbers. For a future day only approved leave is known; on a
// weekly off or holiday no attendance is recorded.
//   employees   in scope (with joiningDate / exitDate)
//   records     attendance records of `date` (employee, status, checkInAt, isLate)
//   leaveIds    employees with approved leave covering `date`
//   dayKind     "working" | "weekly_off" | "holiday"
export const dayCounts = ({ employees, records = [], leaveIds = [], date, today, dayKind = "working" }) => {
  const expected = expectedOn(employees, date);
  const inScope = new Set(expected.map((employee) => String(employee._id)));
  const presentRecords = records.filter((record) => isPresentRecord(record) && inScope.has(String(record.employee)));
  const presentIds = new Set(presentRecords.map((record) => String(record.employee)));
  const onLeave = [...new Set(leaveIds.map(String))].filter((id) => inScope.has(id) && !presentIds.has(id)).length;

  const future = date > today;
  const noAttendance = dayKind !== "working";
  if (future || noAttendance) {
    return { expected: expected.length, present: null, onTime: null, late: null, onLeave, notCheckedIn: null, future, dayKind };
  }

  const late = presentRecords.filter((record) => record.isLate || record.status === "Late").length;
  const present = presentIds.size;
  return {
    expected: expected.length,
    present,
    onTime: present - late,
    late,
    onLeave,
    notCheckedIn: Math.max(0, expected.length - present - onLeave),
    future,
    dayKind,
  };
};

// Present per department: [{ department, present, total }], largest first.
export const departmentRows = (employees, records = []) => {
  const present = new Set(records.filter(isPresentRecord).map((record) => String(record.employee)));
  const rows = new Map();
  for (const employee of employees) {
    const name = employee.department || "No department";
    const row = rows.get(name) || { department: name, present: 0, total: 0 };
    row.total += 1;
    if (present.has(String(employee._id))) row.present += 1;
    rows.set(name, row);
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.department.localeCompare(b.department));
};

const addDays = (date, n) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// The last `count` working days up to and including `end` (oldest first).
// Looks back at most 60 days.
export const lastWorkingDays = (end, count, isWorkingDay) => {
  const days = [];
  for (let i = 0; i < 60 && days.length < count; i += 1) {
    const date = addDays(end, -i);
    if (isWorkingDay(date)) days.unshift(date);
  }
  return days;
};

// Rows of an aggregate grouped by date ({ _id: date, present, minutes,
// withMinutes }) -> one row per requested date. office / remote stay null
// until there is a source for them (biometric punches).
export const presentSeries = (dates, rows = []) => {
  const byDate = new Map(rows.map((row) => [row._id, row]));
  return dates.map((date) => ({ date, present: byDate.get(date)?.present || 0, office: null, remote: null }));
};

// Average worked hours per person per day (records with worked minutes).
export const hoursSeries = (dates, rows = []) => {
  const byDate = new Map(rows.map((row) => [row._id, row]));
  return dates.map((date) => {
    const row = byDate.get(date);
    const hours = row?.withMinutes ? Math.round((row.minutes / row.withMinutes / 60) * 10) / 10 : null;
    return { date, hours };
  });
};

// Important: High or Urgent, not completed, active.
export const isImportantTask = (task) =>
  Boolean(task) && task.isActive !== false && IMPORTANT_PRIORITIES.includes(task.priority) && task.status !== "Completed";

// Important tasks due on `date`, and those overdue before it.
export const importantTaskCounts = (tasks, date) => {
  let due = 0;
  let overdue = 0;
  for (const task of tasks) {
    if (!isImportantTask(task)) continue;
    const day = istDate(task.dueDate);
    if (day === date) due += 1;
    else if (day && day < date) overdue += 1;
  }
  return { due, overdue };
};

// Announcement's calendar day: its publish date when scheduled, else when
// it was published.
export const announcementDay = (announcement) => istDate(announcement.publishAt || announcement.publishedAt || announcement.createdAt);

export { istDate, addDays, sameId };
