// Missed-punch job: flags attendance records that checked in but never
// checked out once their day is over (Attendance.flags "missed_punch").
// The day's status is left as it is; the employee fixes the day with a
// regularisation request (attendance/services/regularisationService.js).
//
// Runs by itself once a day (notifications/jobs/dailyJobs.js, when
// JOBS_AUTORUN is on), from Profile, Jobs, "Run now", or by hand with
// `npm run jobs:missed-punch` (scripts/runMissedPunch.js). Idempotent:
// flagged records are skipped.

import Attendance from "../models/Attendance.js";
import { todayStr } from "../../../shared/utils/time.js";
import { missedPunchFilter } from "./attendanceDays.js";

// options.model: for tests; defaults to Attendance.
export const runMissedPunchJob = async ({ today = todayStr(), since = null, dryRun = false, model = Attendance } = {}) => {
  const filter = missedPunchFilter(today, { since });
  if (dryRun) {
    return { today, since, dryRun: true, flagged: 0, matching: await model.countDocuments(filter) };
  }
  const result = await model.updateMany(filter, { $addToSet: { flags: "missed_punch" } });
  return { today, since, dryRun: false, flagged: result.modifiedCount ?? 0 };
};
