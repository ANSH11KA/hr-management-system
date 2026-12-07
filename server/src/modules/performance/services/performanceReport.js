// Performance report for one period: one row per employee in the
// viewer's scope (team: direct and indirect reports; organisation: HR),
// with the review's progress and ratings beside the facts from the
// records. Ratings that don't exist yet and facts nothing backs are null
// ("No data" in the CSV), never zero. GET /performance/report
// ?period=&department=&format=csv

import Employee from "../../employees/models/Employee.js";
import Company from "../../organization/models/Company.js";
import PerformanceCycleReview from "../models/PerformanceCycleReview.js";
import { scopedEmployeeIds, sameId } from "../../employees/services/teamScope.js";
import { todayStr } from "../../../shared/utils/time.js";
import { text } from "../../../shared/validation/inputs.js";
import { toCsv } from "../../../shared/utils/csv.js";
import { CRITERIA, assertPeriod, periodKeyFor, previousPeriodKey } from "./performanceRules.js";
import { loadFactsForMany, orNoData } from "./performanceFacts.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const MAX_ROWS = 2000;
const round1 = (value) => Math.round(value * 10) / 10;
const avgOf = (values) => {
  const known = values.filter((value) => typeof value === "number");
  return known.length ? round1(known.reduce((sum, value) => sum + value, 0) / known.length) : null;
};
const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "";

// Pure. One row from an employee, their review (or none) and facts.
export const reportRow = (employee, review, facts) => {
  const criteria = Object.fromEntries(CRITERIA.map((c) => [c.key, review?.managerEvaluation?.ratings?.find((r) => r.criterion === c.key)?.rating ?? null]));
  return {
    employee: { _id: employee._id, employeeId: employee.employeeId, name: nameOf(employee), department: employee.department || "" },
    review: review ? { _id: review._id, status: review.status } : null,
    status: review?.status || "Not opened",
    selfSubmitted: Boolean(review?.selfAssessment?.submittedAt),
    selfSkipped: Boolean(review?.selfAssessment?.skipped),
    averageRating: review?.managerEvaluation?.averageRating ?? null,
    overallRating: review?.managerEvaluation?.submittedAt ? review.managerEvaluation.overallRating ?? null : null,
    finalRating: review?.status === "Completed" ? review.finalRating ?? null : null,
    criteria,
    goals: review?.goals?.length || 0,
    improvementPlan: review?.improvementPlan?.required ? review.improvementPlan.status : null,
    facts: facts || null,
  };
};

// Pure. Totals over the rows: counts by status, average final rating,
// rating spread, average facts.
export const reportTotals = (rows) => {
  const byStatus = {};
  for (const row of rows) byStatus[row.status] = (byStatus[row.status] || 0) + 1;
  const spread = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const row of rows) if (row.finalRating) spread[row.finalRating] += 1;
  return {
    employees: rows.length,
    byStatus,
    completed: byStatus.Completed || 0,
    averageFinalRating: avgOf(rows.map((row) => row.finalRating)),
    ratingSpread: spread,
    improvementPlans: rows.filter((row) => row.improvementPlan === "Active").length,
    onTimeRate: avgOf(rows.map((row) => row.facts?.tasks?.onTimeRate)),
    punctualityRate: avgOf(rows.map((row) => row.facts?.attendance?.punctualityRate)),
    darSubmissionRate: avgOf(rows.map((row) => row.facts?.dar?.submissionRate)),
  };
};

// Pure. Rows grouped by department, for comparing teams.
export const byDepartment = (rows) => {
  const groups = new Map();
  for (const row of rows) {
    const key = row.employee.department || "No department";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([department, list]) => ({ department, ...reportTotals(list) }));
};

export const buildPerformanceReport = async (query, { permissions, employee, now = new Date(), loadFacts = loadFactsForMany }) => {
  const { level, employeeIds } = await scopedEmployeeIds({ permissions, employee, org: "performance.hr.manage", team: "performance.team.read", includeInactive: true });
  if (level === "own") throw fail(403, "Performance reports are for your team or the organisation.");

  const today = todayStr(now);
  let cycle = "monthly";
  const companyId = employee?.company;
  if (companyId) cycle = (await Company.findById(companyId).select("performanceCycle").lean())?.performanceCycle || "monthly";
  const periodKey = query?.period || previousPeriodKey(periodKeyFor(today, cycle));
  const period = assertPeriod(periodKey, { cycle: /Q/.test(periodKey) ? "quarterly" : "monthly", today });

  // Reviews of the period in scope (the team report leaves out the
  // manager's own).
  const scoped = employeeIds === null ? null : employeeIds.filter((id) => !sameId(id, employee));
  const reviewFilter = { periodKey: period.key, status: { $ne: "Cancelled" } };
  if (scoped !== null) reviewFilter.employee = { $in: scoped };
  const reviews = await PerformanceCycleReview.find(reviewFilter)
    .select("employee status selfAssessment.submittedAt selfAssessment.skipped managerEvaluation.averageRating managerEvaluation.overallRating managerEvaluation.submittedAt managerEvaluation.ratings finalRating goals improvementPlan")
    .lean();

  // Everyone active now, plus anyone who has a review for the period
  // (they may have left since).
  const filter = { $or: [{ employmentStatus: { $in: ["active", "probation"] } }, { _id: { $in: reviews.map((review) => review.employee) } }] };
  if (scoped !== null) filter._id = { $in: scoped };
  const department = text(query?.department, { label: "Department", max: 100 });
  if (department) filter.department = department;

  const people = await Employee.find(filter)
    .select("employeeId personal.firstName personal.lastName user department company locationId joiningDate employment.lastWorkingDate")
    .populate("user", "name")
    .sort({ employeeId: 1 })
    .limit(MAX_ROWS)
    .lean();
  const reviewBy = new Map(reviews.map((review) => [String(review.employee), review]));
  const facts = await loadFacts(people, { from: period.from, to: period.to, now });

  const rows = people.map((person) => reportRow(person, reviewBy.get(String(person._id)), facts.get(String(person._id))));
  return { period: period.key, from: period.from, to: period.to, scope: level, totals: reportTotals(rows), departments: byDepartment(rows), rows };
};

const rate = (value) => orNoData(value, "%");

export const performanceReportCsv = (report) =>
  toCsv(
    [
      "Employee ID",
      "Name",
      "Department",
      "Period",
      "Status",
      "Self-assessment",
      ...CRITERIA.map((c) => c.label),
      "Average",
      "Overall (evaluator)",
      "Final",
      "Goals set",
      "Improvement plan",
      "Tasks due",
      "Tasks on time",
      "On-time rate",
      "Late days",
      "Early departures",
      "Punctuality",
      "DARs due",
      "DAR submission rate",
    ],
    report.rows.map((row) => [
      row.employee.employeeId || "",
      row.employee.name,
      row.employee.department,
      report.period,
      row.status,
      row.selfSubmitted ? "Submitted" : row.selfSkipped ? "Skipped" : row.review ? "Not submitted" : "",
      ...CRITERIA.map((c) => orNoData(row.criteria[c.key])),
      orNoData(row.averageRating),
      orNoData(row.overallRating),
      orNoData(row.finalRating),
      row.goals,
      row.improvementPlan || "",
      row.facts?.tasks?.due ?? "No data",
      row.facts?.tasks?.noData ? "No data" : row.facts?.tasks?.completedOnTime ?? "No data",
      rate(row.facts?.tasks?.onTimeRate),
      row.facts?.attendance?.noData ? "No data" : row.facts?.attendance?.late ?? "No data",
      row.facts?.attendance?.noData ? "No data" : row.facts?.attendance?.earlyDepartures ?? "No data",
      rate(row.facts?.attendance?.punctualityRate),
      row.facts?.dar?.noData ? "No data" : row.facts?.dar?.due ?? "No data",
      rate(row.facts?.dar?.submissionRate),
    ])
  );
