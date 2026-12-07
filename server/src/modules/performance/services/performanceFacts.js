// Facts for a performance reviewer: what the records say about one
// employee over a review period. Shown beside the ratings, never filling
// them in. A number that can't be computed (no data for the period) is
// null, which the client and CSV show as "No data", never as zero.
//
//   tasks:      tasks due in the period; completed, on time, late, still
//               open and overdue; on-time rate = on time / due
//   attendance: days with a record; late days, early departures,
//               absences; punctuality = days not late / days present
//   dar:        DARs due, submitted, late; submission rate (darReport)

import TaskAssignment from "../../tasks/models/TaskAssignment.js";
import Attendance from "../../attendance/models/Attendance.js";
import { todayStr } from "../../../shared/utils/time.js";
import { loadDayStatuses } from "../../daily-reports/services/darStatusService.js";
import { summarizeDarDays } from "../../daily-reports/services/darReport.js";

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
const idOf = (value) => String(value?._id ?? value);

// The IST date of a Date ("YYYY-MM-DD").
const istDate = (value) => (value instanceof Date && !Number.isNaN(value.getTime()) ? todayStr(value) : null);

// Pure. tasks: assignments of the employee whose due date (IST) is in the
// period. today: "YYYY-MM-DD" (an open task due before it is overdue).
export const summarizeTasks = (tasks, { today }) => {
  const counted = tasks.filter((task) => task.status !== "Cancelled");
  const completed = counted.filter((task) => task.status === "Completed");
  const onTime = completed.filter((task) => istDate(task.completedAt) && istDate(task.completedAt) <= istDate(task.dueDate));
  const overdue = counted.filter((task) => task.status !== "Completed" && istDate(task.dueDate) < today);
  return {
    due: counted.length,
    completed: completed.length,
    completedOnTime: onTime.length,
    completedLate: completed.length - onTime.length,
    open: counted.length - completed.length,
    overdue: overdue.length,
    completionRate: pct(completed.length, counted.length),
    onTimeRate: pct(onTime.length, counted.length),
  };
};

const PRESENT = ["Present", "Late", "Half Day"];

// Pure. records: Attendance rows of the employee in the period.
export const summarizeAttendance = (records) => {
  const present = records.filter((record) => PRESENT.includes(record.status) || (record.checkIn && record.status !== "Absent" && record.status !== "Leave"));
  const late = present.filter((record) => record.isLate === true || record.status === "Late");
  const early = present.filter((record) => (record.earlyDepartureMinutes || 0) > 0);
  return {
    recorded: records.length,
    present: present.length,
    late: late.length,
    earlyDepartures: early.length,
    absent: records.filter((record) => record.status === "Absent").length,
    punctualityRate: present.length ? pct(present.length - late.length, present.length) : null,
  };
};

// Pure. The facts with "no data" where nothing backs the number.
export const factsFrom = ({ tasks, attendance, darDays, today, now = new Date() }) => {
  const taskFacts = summarizeTasks(tasks, { today });
  const attendanceFacts = summarizeAttendance(attendance);
  const dar = summarizeDarDays(darDays, now);
  return {
    tasks: taskFacts.due ? taskFacts : { ...taskFacts, completionRate: null, onTimeRate: null, noData: true },
    attendance: attendanceFacts.recorded ? attendanceFacts : { ...attendanceFacts, punctualityRate: null, noData: true },
    dar: {
      due: dar.due,
      submitted: dar.submitted,
      late: dar.late,
      missing: dar.missing,
      averageHours: dar.averageHours,
      submissionRate: dar.submissionRate,
      ...(dar.due || dar.submitted ? {} : { noData: true }),
    },
  };
};

// Facts for one employee over [from, to] (the review period, cut at
// today). employee: the Employee (with company, locationId, joiningDate,
// employment.lastWorkingDate for the DAR calendar).
export const loadPerformanceFacts = async (employee, { from, to, now = new Date() }) => {
  const today = todayStr(now);
  const end = to < today ? to : today;
  if (from > end) return { from, to, ...factsFrom({ tasks: [], attendance: [], darDays: [], today, now }) };

  const [tasks, attendance] = [
    await TaskAssignment.find({
      assignedTo: employee._id,
      dueDate: { $gte: new Date(`${from}T00:00:00+05:30`), $lte: new Date(`${end}T23:59:59.999+05:30`) },
    })
      .select("status dueDate completedAt")
      .lean(),
    await Attendance.find({ employee: employee._id, date: { $gte: from, $lte: end } })
      .select("status isLate checkIn earlyDepartureMinutes")
      .lean(),
  ];
  const statuses = await loadDayStatuses([employee], { from, to: end, now });
  const darDays = statuses.get(idOf(employee)) || [];
  return { from, to: end, ...factsFrom({ tasks, attendance, darDays, today, now }) };
};

// CSV / display: a number, or "No data".
export const orNoData = (value, suffix = "") => (value === null || value === undefined ? "No data" : `${value}${suffix}`);
