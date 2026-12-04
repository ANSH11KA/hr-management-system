
import mongoose from "mongoose";

import Designation from "../models/Designation.js";
import Company from "../models/Company.js";
import BusinessUnit from "../models/BusinessUnit.js";
import Department from "../models/Department.js";
import JobLevel from "../models/JobLevel.js";
import { wrap } from "../../../shared/utils/wrap.js";

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const validateDesignationData = (body = {}, isUpdate = false) => {
  const data = {};

  if (!isUpdate && !body.company) {
    return { error: "Company is required." };
  }

  if (body.company !== undefined) {
    if (!isValidId(body.company)) {
      return { error: "Invalid company ID." };
    }
    data.company = body.company;
  }

  for (const field of ["businessUnit", "department", "jobLevel"]) {
    if (body[field] === undefined) continue;

    if (body[field] === null || body[field] === "") {
      data[field] = null;
    } else if (!isValidId(body[field])) {
      return { error: `Invalid ${field} ID.` };
    } else {
      data[field] = body[field];
    }
  }

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return { error: "Designation name is required." };
    }
    if (body.name.trim().length > 180) {
      return { error: "Designation name cannot exceed 180 characters." };
    }
    data.name = body.name.trim();
  } else if (!isUpdate) {
    return { error: "Designation name is required." };
  }

  if (body.code !== undefined) {
    if (typeof body.code !== "string") {
      return { error: "Designation code must be valid text." };
    }
    if (body.code.trim().length > 30) {
      return { error: "Designation code cannot exceed 30 characters." };
    }
    data.code = body.code.trim()
      ? body.code.trim().toUpperCase()
      : undefined;
  }

  if (body.description !== undefined) {
    if (typeof body.description !== "string") {
      return { error: "Description must be valid text." };
    }
    if (body.description.trim().length > 2000) {
      return { error: "Description cannot exceed 2000 characters." };
    }
    data.description = body.description.trim();
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") {
      return { error: "isActive must be true or false." };
    }
    data.isActive = body.isActive;
  }

  return { data };
};

const validateDesignationScope = async ({
  company,
  businessUnit,
  department,
  jobLevel,
}) => {
  const companyDoc = await Company.findOne({
    _id: company,
    isActive: true,
  }).select("_id");

  if (!companyDoc) {
    return { error: "Selected company does not exist or is inactive." };
  }

  let businessUnitDoc = null;

  if (businessUnit) {
    businessUnitDoc = await BusinessUnit.findOne({
      _id: businessUnit,
      company,
      isActive: true,
    }).select("_id company");

    if (!businessUnitDoc) {
      return {
        error: "Selected Business Unit does not belong to this active company.",
      };
    }
  }

  if (department) {
    const departmentDoc = await Department.findOne({
      _id: department,
      company,
      isActive: true,
    }).select("_id company businessUnit");

    if (!departmentDoc) {
      return {
        error: "Selected department does not belong to this active company.",
      };
    }

    if (
      businessUnit &&
      departmentDoc.businessUnit.toString() !== businessUnit.toString()
    ) {
      return {
        error: "Selected department does not belong to the selected Business Unit.",
      };
    }
  }

  if (jobLevel) {
    const jobLevelDoc = await JobLevel.findOne({
      _id: jobLevel,
      company,
      isActive: true,
    }).select("_id company");

    if (!jobLevelDoc) {
      return {
        error: "Selected job level does not belong to this active company.",
      };
    }
  }

  return { error: null };
};

const handleDuplicateError = (error, res) => {
  if (error.code !== 11000) return false;

  res.status(409).json({
    message:
      "A Designation with this name or code already exists in this scope.",
  });

  return true;
};

// =====================================
// CREATE DESIGNATION — HR
// =====================================

export const createDesignation = wrap(async (req, res) => {
  const { data, error } = validateDesignationData(req.body);

  if (error) {
    return res.status(400).json({ message: error });
  }

  const scopeValidation = await validateDesignationScope(data);

  if (scopeValidation.error) {
    return res.status(400).json({
      message: scopeValidation.error,
    });
  }

  try {
    const designation = await Designation.create({
      ...data,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      message: "Designation created successfully.",
      designation,
    });
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }
});

// =====================================
// LIST DESIGNATIONS — HR
// =====================================

export const listDesignations = wrap(async (req, res) => {
  const filter = {};

  for (const field of ["company", "businessUnit", "department"]) {
    if (req.query[field] === undefined) continue;

    if (req.query[field] === "null" && field !== "company") {
      filter[field] = null;
    } else if (!isValidId(req.query[field])) {
      return res.status(400).json({
        message: `Invalid ${field} filter.`,
      });
    } else {
      filter[field] = req.query[field];
    }
  }

  if (req.query.status !== undefined) {
    if (!["active", "inactive", "all"].includes(req.query.status)) {
      return res.status(400).json({
        message: "Invalid status filter.",
      });
    }

    if (req.query.status !== "all") {
      filter.isActive = req.query.status === "active";
    }
  }

  const designations = await Designation.find(filter)
    .populate("company", "name code")
    .populate("businessUnit", "name code")
    .populate("department", "name code")
    .populate("jobLevel", "name code rank")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email")
    .sort({ name: 1 });

  return res.status(200).json({
    count: designations.length,
    designations,
  });
});

// =====================================
// GET DESIGNATION — HR
// =====================================

export const getDesignation = wrap(async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid designation ID.",
    });
  }

  const designation = await Designation.findById(req.params.id)
    .populate("company", "name code")
    .populate("businessUnit", "name code")
    .populate("department", "name code")
    .populate("jobLevel", "name code rank")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email");

  if (!designation) {
    return res.status(404).json({
      message: "Designation not found.",
    });
  }

  return res.status(200).json({ designation });
});

// =====================================
// UPDATE DESIGNATION — HR
// =====================================

export const updateDesignation = wrap(async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid designation ID.",
    });
  }

  const designation = await Designation.findById(req.params.id);

  if (!designation) {
    return res.status(404).json({
      message: "Designation not found.",
    });
  }

  const { data, error } = validateDesignationData(req.body, true);

  if (error) {
    return res.status(400).json({ message: error });
  }

  const merged = {
    company: data.company ?? designation.company,
    businessUnit:
      data.businessUnit !== undefined
        ? data.businessUnit
        : designation.businessUnit,
    department:
      data.department !== undefined
        ? data.department
        : designation.department,
    jobLevel:
      data.jobLevel !== undefined
        ? data.jobLevel
        : designation.jobLevel,
  };

  const scopeValidation = await validateDesignationScope(merged);

  if (scopeValidation.error) {
    return res.status(400).json({
      message: scopeValidation.error,
    });
  }

  Object.assign(designation, data);
  designation.updatedBy = req.user._id;

  try {
    await designation.save();

    return res.status(200).json({
      message: "Designation updated successfully.",
      designation,
    });
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }
});

// =====================================
// UPDATE DESIGNATION STATUS — HR
// =====================================

export const updateDesignationStatus = wrap(async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid designation ID.",
    });
  }

  if (typeof req.body.isActive !== "boolean") {
    return res.status(400).json({
      message: "isActive must be true or false.",
    });
  }

  const designation = await Designation.findById(req.params.id);

  if (!designation) {
    return res.status(404).json({
      message: "Designation not found.",
    });
  }

  designation.isActive = req.body.isActive;
  designation.updatedBy = req.user._id;

  await designation.save();

  return res.status(200).json({
    message: `Designation ${req.body.isActive ? "activated" : "deactivated"} successfully.`,
    designation,
  });
});
