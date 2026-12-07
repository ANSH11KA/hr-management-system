import mongoose from "mongoose";

import { RECORD_TYPES } from "../services/transferRules.js";

const assignmentSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      default: null,
    },

    businessUnit: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BusinessUnit",
      default: null,
    },

    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },
    subDepartment: {
  type: mongoose.Schema.Types.ObjectId,
  ref: "Department",
  default: null,
},

    designation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Designation",
      default: null,
    },

    jobLevel: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "JobLevel",
      default: null,
    },

    location: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      default: null,
    },

    reportingManager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },

    functionalManager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },

    projectManagers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Employee",
      },
    ],

    siteManager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },
  },
  { _id: false }
);

const auditHistorySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: [
        "Created",
        "Submitted",
        "Approved",
        "Rejected",
        "Cancelled",
        "Applied",
        "Corrected",
      ],
      required: true,
    },

    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    performedAt: {
      type: Date,
      default: Date.now,
    },

    remarks: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },
  },
  { _id: true }
);

const employeeTransferSchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },

    transferNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: undefined,
    },

    // TRANSFER_TYPES, or "Correction": an HR correction of a mistake,
    // applied at once (services/transferRules.js).
    transferType: {
      type: String,
      enum: RECORD_TYPES,
      default: "Multiple Changes",
    },

    from: {
      type: assignmentSchema,
      required: true,
    },

    to: {
      type: assignmentSchema,
      required: true,
    },

    effectiveDate: {
      type: Date,
      required: true,
    },

    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 2000,
    },
        backdatedReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },

    status: {
      type: String,
      enum: [
        "Draft",
        "Pending",
        "Approved",
        "Rejected",
        "Cancelled",
        "Applied",
      ],
      default: "Draft",
      index: true,
    },

    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    reviewedAt: {
      type: Date,
      default: null,
    },

    rejectionReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },

    appliedAt: {
      type: Date,
      default: null,
    },
        appliedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    cancelledAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },
    auditHistory: {
  type: [auditHistorySchema],
  default: [],
},
  },
  { timestamps: true }
);

employeeTransferSchema.index(
  { employee: 1, effectiveDate: -1 }
);

employeeTransferSchema.index(
  { transferNumber: 1 },
  {
    unique: true,
    name: "unique_employee_transfer_number",
    partialFilterExpression: {
      transferNumber: { $type: "string" },
    },
  }
);

employeeTransferSchema.index(
  { employee: 1 },
  {
    unique: true,
    name: "unique_active_employee_transfer",
    partialFilterExpression: {
      $or: [
        { status: "Draft" },
        { status: "Pending" },
        { status: "Approved" },
      ],
    },
  }
);

const EmployeeTransfer =
  mongoose.models.EmployeeTransfer ||
  mongoose.model("EmployeeTransfer", employeeTransferSchema);

export default EmployeeTransfer;
