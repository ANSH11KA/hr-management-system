import mongoose from "mongoose";

// One job on one India-time day (jobs/jobRunner.js). The unique index is the
// lock: only one run of a job at a time, on any number of API copies, and the
// automatic check runs a job at most once a day once it has succeeded.
//
//   running  someone holds it until expiresAt (a crashed run frees itself)
//   done     the day's run succeeded: the automatic check skips the job
//   failed   the next automatic check (hourly) tries again
const jobLockSchema = new mongoose.Schema(
  {
    job: { type: String, required: true },
    day: { type: String, required: true }, // YYYY-MM-DD, Asia/Kolkata
    state: { type: String, enum: ["running", "done", "failed"], required: true },
    trigger: { type: String, enum: ["auto", "manual"], default: "manual" },
    lockedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

jobLockSchema.index({ job: 1, day: 1 }, { unique: true });
// Old days are of no use after a while.
jobLockSchema.index({ createdAt: 1 }, { expireAfterSeconds: 120 * 24 * 3600 });

export default mongoose.models.JobLock || mongoose.model("JobLock", jobLockSchema);
