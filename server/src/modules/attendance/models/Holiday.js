import mongoose from "mongoose";

// A company holiday. Applies to every employee of the company, or only to
// those whose Location is in one of `states` (matched to
// Location.address.state, ignoring case). See services/workCalendar.js.
//
// Records created before holidays were scoped have no company: they still
// apply to everyone until `npm run migrate:holidays` assigns one.

export const HOLIDAY_TYPES = ["Company", "State", "National", "Other"];

const holidaySchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    // Business date, YYYY-MM-DD.
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },

    type: {
      type: String,
      enum: HOLIDAY_TYPES,
      default: "Company",
    },

    // Empty: all of the company's employees.
    states: {
      type: [{ type: String, trim: true, maxlength: 100 }],
      default: [],
    },

    description: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

// The same date can hold different holidays (e.g. regional festivals for
// different states), but not the same holiday twice.
holidaySchema.index(
  { company: 1, date: 1, name: 1 },
  { unique: true, name: "unique_company_holiday" }
);
holidaySchema.index({ date: 1, isActive: 1 });

export default mongoose.model("Holiday", holidaySchema);
