import mongoose from "mongoose";

// A company holiday. Applies to every employee of the company, or, when
// limited, only to those whose Location is one of `locations` or whose
// Location's state is one of `states` (matched to Location.address.state,
// ignoring case). See services/workCalendar.js.
//
// type "Optional": an optional (restricted) holiday. It is a day off only
// for an employee who chose it (OptionalHolidayChoice), up to the
// company's Company.optionalHolidaysPerYear.
//
// Records created before holidays were scoped have no company: they still
// apply to everyone until `npm run migrate:holidays` assigns one.
//
// One holiday given to several companies at once is one record per
// company, sharing a groupId, so the per-company unique index and the
// attendance and leave calendars (workCalendar.js) work unchanged. HR edits
// or deletes either one company's record or the whole group.

export const HOLIDAY_TYPES = ["Company", "State", "National", "Festival", "Optional", "Other"];

export const OPTIONAL_HOLIDAY_TYPE = "Optional";

const holidaySchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    // Shared by the records created together for several companies; null
    // for a holiday on its own (older records, or one taken out of its
    // group by an "only this company" edit).
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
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

    // Both empty: all of the company's employees. Otherwise employees whose
    // location's state is in `states` or whose location is in `locations`
    // (the company's own locations).
    states: {
      type: [{ type: String, trim: true, maxlength: 100 }],
      default: [],
    },

    locations: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Location" }],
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
