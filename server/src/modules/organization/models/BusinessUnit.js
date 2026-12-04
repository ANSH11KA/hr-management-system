import mongoose from "mongoose";

const businessUnitSchema = new mongoose.Schema(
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
    },

    code: {
      type: String,
      trim: true,
      uppercase: true,
      default: undefined,
    },

    description: {
      type: String,
      trim: true,
      default: "",
    },

    head: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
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

// Names must be unique within a company.
businessUnitSchema.index(
  { company: 1, name: 1 },
  { unique: true, name: "unique_business_unit_name_per_company" }
);

// Codes are optional but must be unique within a company when provided.
businessUnitSchema.index(
  { company: 1, code: 1 },
  {
    unique: true,
    name: "unique_business_unit_code_per_company",
    partialFilterExpression: {
      code: { $type: "string" },
    },
  }
);

const BusinessUnit =
  mongoose.models.BusinessUnit ||
  mongoose.model("BusinessUnit", businessUnitSchema);

export default BusinessUnit;
