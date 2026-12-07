
import mongoose from "mongoose";

// =====================================
// DATE VALIDATION
// =====================================

const isValidDate = (value) => {
  if (typeof value !== "string") return false;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

// =====================================
// BLOCKER DETAILS
// =====================================

const blockerSchema = new mongoose.Schema({
  description: {
    type: String,
    required: true,
    maxlength: 2000,
    trim: true,
  },

  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Employee",
    default: null,
  },

  status: {
    type: String,
    enum: ["Open", "In Progress", "Resolved"],
    default: "Open",
  },

  createdAt: {
    type: Date,
    default: Date.now,
  },

  resolvedAt: {
    type: Date,
    default: null,
  },
});

// =====================================
// TASK REVIEW HISTORY
// =====================================

const reviewHistorySchema = new mongoose.Schema({
  action: {
    type: String,
    enum: [
      "Approved",
      "Rejected",
      "Revision Required",
      "Reopened",
    ],
    required: true,
  },

  performedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Employee",
    default: null,
  },

  remarks: {
    type: String,
    maxlength: 2000,
    default: "",
    trim: true,
  },

  timestamp: {
    type: Date,
    default: Date.now,
  },
});

// =====================================
// MANAGER REVIEW DETAILS
// =====================================

const reviewSchema = new mongoose.Schema({
  status: {
    type: String,
    enum: [
      "Pending",
      "Approved",
      "Rejected",
      "Revision Required",
    ],
    default: "Pending",
  },

  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Employee",
    default: null,
  },

  reviewedAt: {
    type: Date,
    default: null,
  },

  deadline: {
    type: Date,
    default: null,
  },

  reopenedAt: {
    type: Date,
    default: null,
  },

  reopenUntil: {
    type: Date,
    default: null,
  },

  remarks: {
    type: String,
    maxlength: 2000,
    default: "",
    trim: true,
  },

  reviewHistory: {
    type: [reviewHistorySchema],
    default: [],
  },
});

// =====================================
// INDIVIDUAL DAR TASK ENTRY
// =====================================

const taskSchema = new mongoose.Schema({
  // Legacy reference.
  // Existing DAR records continue referencing Task.
  task: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Task",
    default: null,
  },

  // New reference to an actual employee task assignment.
  taskAssignment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "TaskAssignment",
    default: null,
  },

  // Allows employees to report manual/unassigned work.
  // This also preserves the task title if the original
  // task or assignment is later deactivated.
  taskNameSnapshot: {
    type: String,
    required: true,
    trim: true,
    maxlength: 150,
  },

  description: {
    type: String,
    maxlength: 3000,
    default: "",
    trim: true,
  },

  startTime: {
    type: Date,
    default: null,
  },

  endTime: {
    type: Date,
    default: null,
    validate: {
      validator: function (value) {
        if (!value || !this.startTime) return true;
        return value >= this.startTime;
      },
      message: "End time cannot be earlier than start time.",
    },
  },

  hoursSpent: {
    type: Number,
    min: 0,
    max: 24,
    default: 0,
  },

  status: {
    type: String,
    enum: [
      "Pending",
      "In Progress",
      "Completed",
      "On Hold",
    ],
    default: "In Progress",
  },

  lastUpdatedAt: {
    type: Date,
    default: Date.now,
  },

  blockers: {
    type: [blockerSchema],
    default: [],
  },

  review: {
    type: reviewSchema,
    default: () => ({}),
  },
});

// =====================================
// MAIN DAILY REPORT
// =====================================

const reportSchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: false,
    },

    reportDate: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: isValidDate,
        message: "Report date must be a valid YYYY-MM-DD date.",
      },
    },

    // A draft may have no lines yet; a submitted report needs one.
    tasks: {
      type: [taskSchema],
      default: [],
      validate: {
        validator: function (tasks) {
          return Array.isArray(tasks) && (tasks.length > 0 || this.overallStatus === "Draft");
        },
        message: "At least one task is required.",
      },
    },

    // darRules.DAR_STATUSES. "Under Review" only on older reports (lines
    // reviewed one by one).
    overallStatus: {
      type: String,
      enum: [
        "Draft",
        "Submitted",
        "Under Review",
        "Approved",
        "Rejected",
        "Revision Required",
      ],
      default: "Draft",
    },

    // The latest submission.
    submittedAt: {
      type: Date,
      default: null,
    },

    // The first submission decides lateness (darRules.submissionFields).
    // Older reports: null (not computed).
    firstSubmittedAt: { type: Date, default: null },
    deadline: { type: Date, default: null },
    isLate: { type: Boolean, default: null },
    lateMinutes: { type: Number, min: 0, default: null },

    // Sum of the lines' hours (darRules.computeHours). Older reports: null.
    totalHours: { type: Number, min: 0, max: 24, default: null },

    workDescription: {
      type: String,
      maxlength: 3000,
      default: "",
      trim: true,
    },

    // The decision on the whole report (darRules.reviewOutcome). Older
    // reports were reviewed line by line (tasks[].review) instead.
    review: {
      decision: { type: String, enum: ["approved", "rejected", "revision", null], default: null },
      remarks: { type: String, trim: true, maxlength: 2000, default: "" },
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      byEmployee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
      at: { type: Date, default: null },
    },

    // Files added by the employee (darRules.MAX_DAR_ATTACHMENTS).
    attachments: {
      type: [
        new mongoose.Schema(
          {
            originalName: { type: String, required: true, trim: true, maxlength: 200 },
            storedName: { type: String, required: true },
            mimeType: { type: String, required: true },
            size: { type: Number, required: true, min: 0 },
            uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
            uploadedAt: { type: Date, default: Date.now },
            removedAt: { type: Date, default: null },
            removedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
          },
          {
            _id: true,
            // The stored file name stays on the server.
            toJSON: {
              transform: (doc, ret) => {
                delete ret.storedName;
                return ret;
              },
            },
          }
        ),
      ],
      default: [],
    },

    // Every status change (darRules). Older reports have none.
    history: {
      type: [
        new mongoose.Schema(
          {
            action: {
              type: String,
              enum: ["created", "draft_saved", "submitted", "resubmitted", "approved", "rejected", "revision_requested", "reopened"],
              required: true,
            },
            fromStatus: { type: String, default: null },
            toStatus: { type: String, default: null },
            by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
            byEmployee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
            note: { type: String, trim: true, maxlength: 2000, default: "" },
            at: { type: Date, default: Date.now },
          },
          { _id: true }
        ),
      ],
      default: [],
    },

    // Report-level fields. API names (darRules.DAR_TEXT_FIELDS):
    // completedWork = workCompleted, pendingWork = inProgress,
    // challenges = blockers.
    workCompleted: {
      type: String,
      maxlength: 3000,
      default: "",
      trim: true,
    },

    inProgress: {
      type: String,
      maxlength: 3000,
      default: "",
      trim: true,
    },

    blockers: {
      type: String,
      maxlength: 3000,
      default: "",
      trim: true,
    },

    nextDayPlan: {
      type: String,
      maxlength: 3000,
      default: "",
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// =====================================
// DATABASE INDEXES
// =====================================

reportSchema.index(
  { employee: 1, reportDate: 1 },
  {
    unique: true,
    name: "unique_employee_daily_report",
  }
);

reportSchema.index(
  { reportDate: -1 },
  { name: "report_date_index" }
);

reportSchema.index(
  { overallStatus: 1, submittedAt: -1 },
  { name: "report_status_submission_index" }
);

// =====================================
// EXPORT MODEL
// =====================================

const DailyReport = mongoose.model(
  "DailyReport",
  reportSchema
);

export default DailyReport;
