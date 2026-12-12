import mongoose from "mongoose";

// Work breakdown entries (docs/WORK_BREAKDOWN.md): what is planned or was
// done, when and with whose help, under a task or under a line of a daily report, nested
// up to MAX_DEPTH levels. Rules: work-breakdown/services/workEntryRules.js.
//
// One document per entry (not embedded), so a task or report can have
// many entries without growing, and a branch can be read in one query
// through `ancestors`.

const { ObjectId } = mongoose.Schema.Types;

export const PARENT_TYPES = Object.freeze(["task", "dar_line"]);

const workEntrySchema = new mongoose.Schema(
  {
    parentType: { type: String, enum: PARENT_TYPES, required: true },

    // parentType "task"
    task: { type: ObjectId, ref: "TaskAssignment", default: null },

    // parentType "dar_line": the report and the line's _id inside it
    report: { type: ObjectId, ref: "DailyReport", default: null },
    line: { type: ObjectId, default: null },

    // The employee the task or report belongs to (scope checks).
    owner: { type: ObjectId, ref: "Employee", required: true },

    // Nesting: null for an entry directly under the task or line.
    parentEntry: { type: ObjectId, ref: "WorkEntry", default: null },
    depth: { type: Number, min: 1, required: true },
    // Every entry above this one, top first.
    ancestors: { type: [{ type: ObjectId, ref: "WorkEntry" }], default: [] },

    // A plan ("todo") or a record ("done"). A DAR line's are always done.
    // Older records have no status: done (scripts/migrateWorkEntryStatus.js).
    status: { type: String, enum: ["todo", "done"], default: "done" },
    doneAt: { type: Date, default: null },
    doneBy: { type: ObjectId, ref: "User", default: null },

    text: { type: String, required: true, trim: true, maxlength: 500 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    // Required when done; a plan may leave both out (null).
    startTime: { type: String, default: null, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    endTime: { type: String, default: null, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    // From start and end; stored for totals (null without times).
    minutes: { type: Number, min: 1, max: 1440, default: null },
    // Manual order among siblings without times on the same date.
    position: { type: Number, default: 0 },

    helped: { type: Boolean, default: false },
    helpers: { type: [{ type: ObjectId, ref: "Employee" }], default: [] },
    // Optional: one of the task's help requests.
    helpRequest: { type: ObjectId, ref: "TeamHelpRequest", default: null },

    employeeRemark: { type: String, trim: true, maxlength: 1000, default: "" },

    managerRemark: { type: String, trim: true, maxlength: 1000, default: "" },
    managerRemarkBy: { type: ObjectId, ref: "User", default: null },
    managerRemarkAt: { type: Date, default: null },

    createdBy: { type: ObjectId, ref: "User", required: true },
    createdByEmployee: { type: ObjectId, ref: "Employee", default: null },
    createdAt: { type: Date, default: Date.now },
    updatedBy: { type: ObjectId, ref: "User", default: null },
    updatedAt: { type: Date, default: null },

    // Converted from an old one-level task step (scripts/migrateTaskStepsToWorkEntries.js):
    // the step's _id and its full original content, so nothing is lost.
    legacyStep: {
      type: new mongoose.Schema({ step: { type: ObjectId, required: true }, data: { type: mongoose.Schema.Types.Mixed } }, { _id: false }),
      default: undefined,
    },

    // Soft delete: the entry stays for history, hidden everywhere.
    deletedAt: { type: Date, default: null },
    deletedBy: { type: ObjectId, ref: "User", default: null },
  },
  { versionKey: false }
);

workEntrySchema.index({ task: 1, parentEntry: 1, deletedAt: 1 });
workEntrySchema.index({ report: 1, line: 1, parentEntry: 1, deletedAt: 1 });
workEntrySchema.index({ owner: 1, date: 1 });
workEntrySchema.index({ ancestors: 1 });
// Each old step is converted once.
workEntrySchema.index({ "legacyStep.step": 1 }, { unique: true, partialFilterExpression: { "legacyStep.step": { $exists: true } } });

export default mongoose.models.WorkEntry || mongoose.model("WorkEntry", workEntrySchema);
