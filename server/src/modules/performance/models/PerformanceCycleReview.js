// A performance review for one period of the company's cycle
// (performance/services/performanceRules.js). The older daily and monthly
// single ratings stay in PerformanceReview and stay readable.
import mongoose from "mongoose";

import { CRITERION_KEYS, GOAL_STATUSES, PLAN_STATUSES, REVIEW_STATUSES } from "../services/performanceRules.js";

const ratingSchema = new mongoose.Schema(
  {
    criterion: { type: String, enum: CRITERION_KEYS, required: true },
    rating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { _id: false }
);

const goalSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 200, required: true },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    targetDate: { type: String, default: null },
    status: { type: String, enum: GOAL_STATUSES, default: "Not Started" },
    setBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const historySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ["opened", "self_saved", "self_submitted", "self_skipped", "evaluation_saved", "evaluated", "completed", "returned", "cancelled", "plan_updated"],
      required: true,
    },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    byEmployee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    viaFallback: { type: Boolean, default: false },
    // HR's step done by a finaliser (performance.review.finalise).
    viaFinaliser: { type: Boolean, default: false },
    note: { type: String, trim: true, maxlength: 2000, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const performanceCycleReviewSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", default: null },
    cycle: { type: String, enum: ["monthly", "quarterly"], required: true },
    periodKey: { type: String, required: true, trim: true },
    periodFrom: { type: String, required: true },
    periodTo: { type: String, required: true },
    status: { type: String, enum: REVIEW_STATUSES, default: "Self Assessment", index: true },

    openedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    selfAssessment: {
      ratings: { type: [ratingSchema], default: [] },
      achievements: { type: String, trim: true, maxlength: 3000, default: "" },
      challenges: { type: String, trim: true, maxlength: 3000, default: "" },
      // Notes on the goals set in the previous review: [{ goal, note }].
      goalNotes: {
        type: [new mongoose.Schema({ goal: { type: mongoose.Schema.Types.ObjectId, default: null }, title: String, note: { type: String, trim: true, maxlength: 1000 } }, { _id: false })],
        default: [],
      },
      savedAt: { type: Date, default: null },
      submittedAt: { type: Date, default: null },
      // The evaluator went ahead without one (with the reason).
      skipped: { type: Boolean, default: false },
      skippedNote: { type: String, trim: true, maxlength: 1000, default: "" },
    },

    managerEvaluation: {
      ratings: { type: [ratingSchema], default: [] },
      averageRating: { type: Number, min: 1, max: 5, default: null },
      overallRating: { type: Number, min: 1, max: 5, default: null },
      comments: { type: String, trim: true, maxlength: 3000, default: "" },
      strengths: { type: String, trim: true, maxlength: 2000, default: "" },
      improvementAreas: { type: String, trim: true, maxlength: 2000, default: "" },
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      byEmployee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
      viaFallback: { type: Boolean, default: false },
      savedAt: { type: Date, default: null },
      submittedAt: { type: Date, default: null },
    },

    hrReview: {
      decision: { type: String, enum: ["completed", "returned", null], default: null },
      comments: { type: String, trim: true, maxlength: 3000, default: "" },
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      at: { type: Date, default: null },
      viaFinaliser: { type: Boolean, default: false },
    },

    // The overall rating once completed: HR's, else the evaluator's.
    finalRating: { type: Number, min: 1, max: 5, default: null },

    // Goals for the next period (the next review's goal achievement).
    goals: { type: [goalSchema], default: [] },

    improvementPlan: {
      required: { type: Boolean, default: false },
      areas: { type: String, trim: true, maxlength: 2000, default: "" },
      actions: { type: String, trim: true, maxlength: 2000, default: "" },
      startDate: { type: String, default: null },
      endDate: { type: String, default: null },
      status: { type: String, enum: [...PLAN_STATUSES, null], default: null },
      setBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      updatedAt: { type: Date, default: null },
    },

    cancelReason: { type: String, trim: true, maxlength: 1000, default: "" },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true }
);

// One open or completed review per employee and period.
performanceCycleReviewSchema.index(
  { employee: 1, periodKey: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ["Self Assessment", "Manager Evaluation", "HR Review", "Completed"] } }, name: "one_review_per_period" }
);
performanceCycleReviewSchema.index({ status: 1, periodKey: 1 });

export default mongoose.models.PerformanceCycleReview || mongoose.model("PerformanceCycleReview", performanceCycleReviewSchema);
