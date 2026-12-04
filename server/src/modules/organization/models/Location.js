import mongoose from "mongoose";

const LOCATION_TYPES = [
  "Head Office",
  "Branch Office",
  "Project Site",
  "Construction Site",
  "IT Office",
  "Remote",
  "Other",
];

const locationSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    businessUnit: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BusinessUnit",
      default: null,
      index: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    code: {
      type: String,
      trim: true,
      uppercase: true,
      default: undefined,
    },

    type: {
      type: String,
      enum: LOCATION_TYPES,
      default: "Other",
    },

    address: {
      addressLine1: { type: String, trim: true, default: "" },
      addressLine2: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      district: { type: String, trim: true, default: "" },
      state: { type: String, trim: true, default: "" },
      postalCode: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "India" },
    },

    coordinates: {
      latitude: {
        type: Number,
        min: -90,
        max: 90,
        default: null,
      },
      longitude: {
        type: Number,
        min: -180,
        max: 180,
        default: null,
      },
    },

    contactPerson: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },

    phone: {
      type: String,
      trim: true,
      default: "",
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true,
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

locationSchema.index(
  { company: 1, name: 1 },
  { unique: true, name: "unique_location_name_per_company" }
);

locationSchema.index(
  { company: 1, code: 1 },
  {
    unique: true,
    name: "unique_location_code_per_company",
    partialFilterExpression: {
      code: { $type: "string" },
    },
  }
);

const Location =
  mongoose.models.Location ||
  mongoose.model("Location", locationSchema);

export default Location;

export { LOCATION_TYPES };
