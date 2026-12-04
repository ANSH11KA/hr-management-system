import mongoose from "mongoose";

const designationSchema = new mongoose.Schema(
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

    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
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

    description: {
      type: String,
      trim: true,
      default: "",
    },

    jobLevel: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "JobLevel",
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

designationSchema.index(
  { company: 1, businessUnit: 1, department: 1, name: 1 },
  { unique: true, name: "unique_designation_name_in_scope" }
);

designationSchema.index(
  { company: 1, code: 1 },
  {
    unique: true,
    name: "unique_designation_code_per_company",
    partialFilterExpression: {
      code: { $type: "string" },
    },
  }
);

const Designation =
  mongoose.models.Designation ||
  mongoose.model("Designation", designationSchema);

export default Designation;
