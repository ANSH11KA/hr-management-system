import mongoose from "mongoose";

// A working shift. Which shift an employee works (services/shiftRules.js):
//   Employee.shift  ->  their Location.shift  ->  the company's default
//   shift  ->  the built-in default (RULES in shared/utils/rules.js).
// Times are "HH:MM" in the business timezone (Asia/Kolkata).
// isNightShift: the shift ends the next day. Its attendance record is
// dated by the day it started; check-out (and a check-in after midnight)
// on the next morning go to that record (shiftRules.shiftDayOf /
// currentRecord).

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const shiftSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    name: { type: String, required: true, trim: true, maxlength: 80 },
    code: { type: String, trim: true, uppercase: true, maxlength: 20, default: "" },

    startTime: { type: String, required: true, match: TIME },
    endTime: { type: String, required: true, match: TIME },

    // Checking in more than this many minutes after startTime is late.
    graceMinutes: { type: Number, min: 0, max: 240, default: 15 },

    // Working minutes (breaks excluded) for a half and a full day.
    halfDayMinutes: { type: Number, min: 0, max: 1440, default: 240 },
    fullDayMinutes: { type: Number, min: 1, max: 1440, default: 480 },

    // Longest lunch / break before it is flagged.
    maxBreakMinutes: { type: Number, min: 0, max: 480, default: 60 },

    isNightShift: { type: Boolean, default: false },

    // One default per company: used when neither the employee nor their
    // location has a shift.
    isDefault: { type: Boolean, default: false },

    isActive: { type: Boolean, default: true },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

shiftSchema.index({ company: 1, name: 1 }, { unique: true, name: "unique_shift_name_per_company" });
shiftSchema.index(
  { company: 1 },
  { unique: true, name: "one_default_shift_per_company", partialFilterExpression: { isDefault: true } }
);

export default mongoose.model("Shift", shiftSchema);
