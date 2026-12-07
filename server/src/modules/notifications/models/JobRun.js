import mongoose from "mongoose";

// One run of a reminder job (notifications/jobs/reminderJobs.js): who
// started it (null = a scheduler, none today), when, and what it did.
const jobRunSchema = new mongoose.Schema(
  {
    job: { type: String, required: true, index: true },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    status: { type: String, enum: ["running", "done", "failed"], default: "running" },
    // { checked, sent, ... } as the job reports it.
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: "" },
  },
  { timestamps: false, minimize: false }
);

jobRunSchema.index({ job: 1, startedAt: -1 });

export default mongoose.models.JobRun || mongoose.model("JobRun", jobRunSchema);
