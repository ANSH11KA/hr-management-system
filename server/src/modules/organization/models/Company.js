import mongoose from "mongoose";

import {
  ENTITY_TYPES,
  COMPANY_STATUSES,
} from "../utils/companyProfileConstants.js";

const companySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    legalName: {
      type: String,
      trim: true,
      default: "",
    },

    code: {
      type: String,
      trim: true,
      uppercase: true,
      default: undefined,
      sparse: true,
      unique: true,
    },

    industry: {
      type: String,
      trim: true,
      default: "",
    },

    registrationNumber: {
      type: String,
      trim: true,
      default: "",
    },

    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },

    phone: {
      type: String,
      trim: true,
      default: "",
    },

    website: {
      type: String,
      trim: true,
      default: "",
    },

    logo: {
      type: String,
      default: "",
    },

    // DEPRECATED: replaced by the CompanyAddress collection. Kept read-only so
    // old data is never lost; companyAddressService copies it into a
    // Registered office address the first time the company is loaded.
    address: {
      addressLine1: { type: String, trim: true, default: "" },
      addressLine2: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      state: { type: String, trim: true, default: "" },
      postalCode: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "India" },
    },

    // Set once the embedded address has been checked and copied (or found
    // already present). migrateEmbeddedAddress does nothing after that.
    addressMigratedAt: {
      type: Date,
      default: null,
    },

    timezone: {
      type: String,
      trim: true,
      default: "Asia/Kolkata",
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: "INR",
    },

    // JavaScript weekday values: Sunday = 0, Monday = 1, ..., Saturday = 6.
    workingDays: {
      type: [
        {
          type: Number,
          min: 0,
          max: 6,
        },
      ],
      default: [1, 2, 3, 4, 5, 6],
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },

    // Company Profile §4 / 01 Basic info.
    entityType: {
      type: String,
      enum: ENTITY_TYPES,
      default: undefined,
    },

    // Legal status. No schema default: records created before this field
    // existed derive it from isActive (see companyProfileStatus.js).
    companyStatus: {
      type: String,
      enum: COMPANY_STATUSES,
      default: undefined,
    },

    // 01 Basic info: proof and logo live in CompanyDocument.
    registrationProofDocument: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CompanyDocument",
      default: null,
    },

    // Which proof was given, for entity types that accept one of several
    // (ENTITY_PROOF[entityType].options, e.g. proprietorship: "udyam").
    // "" for the others.
    registrationProofOption: { type: String, trim: true, default: "" },

    logoDocument: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CompanyDocument",
      default: null,
    },

    // 02 Legal.
    tradeName: { type: String, trim: true, default: "" },
    // YYYY-MM-DD.
    incorporationDate: { type: String, default: "" },

    // 03 Tax (company level). CIN is registrationNumber above.
    pan: { type: String, trim: true, uppercase: true, default: "" },
    lin: { type: String, trim: true, uppercase: true, default: "" },
    udyam: { type: String, trim: true, uppercase: true, default: "" },

    // 07 Contact info. contactEmail (official email), phone and website
    // above are the existing fields.
    hrEmail: { type: String, trim: true, lowercase: true, default: "" },
    financeEmail: { type: String, trim: true, lowercase: true, default: "" },
    payrollEmail: { type: String, trim: true, lowercase: true, default: "" },
    alternatePhone: { type: String, trim: true, default: "" },
    fax: { type: String, trim: true, default: "" },
    primaryContact: {
      name: { type: String, trim: true, default: "" },
      designation: { type: String, trim: true, default: "" },
    },

    // 09 Settings. timezone, currency and workingDays are above.
    country: { type: String, trim: true, default: "India" },
    // 1 = January … 12 = December. Locked to 4 (April) for Indian entities.
    financialYearStartMonth: { type: Number, min: 1, max: 12, default: 4 },
    dateFormat: { type: String, enum: ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"], default: "DD/MM/YYYY" },
    language: { type: String, trim: true, default: "en" },
    description: { type: String, trim: true, default: "" },
    // How many optional holidays (Holiday.type "Optional") an employee may
    // choose in a calendar year.
    optionalHolidaysPerYear: { type: Number, min: 0, max: 30, default: 2 },
    // Portals a DSC can be registered on, added by the company next to the
    // built-in ones (DSC_PORTALS). Keys never change ("custom_<slug>").
    dscPortalOptions: {
      type: [{ _id: false, key: String, label: String }],
      default: undefined,
    },
    // Bank account purposes (utils/bankPurposes.js). Unset: the five
    // defaults. Keys never change; rows are disabled, not removed.
    bankAccountPurposes: {
      type: [{ _id: false, key: String, label: String, active: { type: Boolean, default: true } }],
      default: undefined,
    },
    // Exit clearance checklist (employees/services/exitClearanceRules.js);
    // unset: the defaults (IT, Finance, Admin, Manager, HR).
    exitClearanceItems: {
      type: [{ _id: false, key: String, label: String, active: { type: Boolean, default: true } }],
      default: undefined,
    },
    // Team help requests (tasks/services/helpRequestRules.js): when true,
    // every request is reviewed by the helper's manager, even within one
    // team. Off: only when the helper reports to someone else.
    helpRequestAlwaysReview: { type: Boolean, default: false },
    // DAR deadline (daily-reports/services/darRules.js): a DAR for a day is
    // due by this time (IST, "HH:MM") the next day; later is marked late.
    darDeadlineTime: { type: String, trim: true, default: "11:00" },
    // Performance review cycle (performance/services/performanceRules.js).
    performanceCycle: { type: String, enum: ["monthly", "quarterly"], default: "monthly" },
    // Set on the first Settings save; until then the section is "not started"
    // even though its fields have defaults.
    settingsSavedAt: { type: Date, default: null },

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

companySchema.index({ name: 1 });

const Company =
  mongoose.models.Company ||
  mongoose.model("Company", companySchema);

export default Company;
