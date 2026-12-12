import mongoose from "mongoose";

// One run of a job (notifications/jobs/jobRunner.js): who started it
// (null with trigger "auto" = the automatic daily check), when, the
// India-time day it ran for, and what it did (counts only).
const jobRunSchema = new mongoose.Schema(
  {
    job: { type: String, required: true, index: true },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    trigger: { type: String, enum: ["auto", "manual"], default: "manual" },
    day: { type: String, default: "" },
    status: { type: String, enum: ["running", "done", "failed"], default: "running" },
    // { checked, sent, ... } as the job reports it.
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: "" },
  },
  { timestamps: false, minimize: false }
);

jobRunSchema.index({ job: 1, startedAt: -1 });

export default mongoose.models.JobRun || mongoose.model("JobRun", jobRunSchema);
