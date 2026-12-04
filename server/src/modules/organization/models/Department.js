import mongoose from "mongoose";

const departmentSchema = new mongoose.Schema(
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
      required: true,
      index: true,
    },

    parentDepartment: {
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

// Department names are unique within the same business unit and parent.
departmentSchema.index(
  {
    businessUnit: 1,
    parentDepartment: 1,
    name: 1,
  },
  {
    unique: true,
    name: "unique_department_name_within_parent",
  }
);

// Optional department codes are unique within a business unit.
departmentSchema.index(
  { businessUnit: 1, code: 1 },
  {
    unique: true,
    name: "unique_department_code_per_business_unit",
    partialFilterExpression: {
      code: { $type: "string" },
    },
  }
);

const Department =
  mongoose.models.Department ||
  mongoose.model("Department", departmentSchema);

export default Department;
