import mongoose from "mongoose";

// An employee's choice of an optional holiday (Holiday.type "Optional").
// While "Chosen", the date is a holiday in that employee's work calendar
// (services/workCalendar.js), so attendance and leave treat it as a day
// off. Withdrawn choices are kept for the record. Rules:
// services/optionalHolidayRules.js.

const optionalHolidayChoiceSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    holiday: { type: mongoose.Schema.Types.ObjectId, ref: "Holiday", required: true },

    // Copied from the holiday, for the yearly quota and calendar queries.
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    year: { type: Number, required: true },

    status: { type: String, enum: ["Chosen", "Withdrawn"], default: "Chosen" },

    chosenBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    chosenAt: { type: Date, default: Date.now },
    withdrawnBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    withdrawnAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// One current choice per employee and holiday.
optionalHolidayChoiceSchema.index(
  { employee: 1, holiday: 1 },
  { unique: true, name: "one_choice_per_holiday", partialFilterExpression: { status: "Chosen" } }
);
optionalHolidayChoiceSchema.index({ employee: 1, year: 1, status: 1 });
optionalHolidayChoiceSchema.index({ date: 1, status: 1 });

export default mongoose.models.OptionalHolidayChoice ||
  mongoose.model("OptionalHolidayChoice", optionalHolidayChoiceSchema);
