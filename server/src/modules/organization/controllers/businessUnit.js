
import mongoose from "mongoose";

import BusinessUnit from "../models/BusinessUnit.js";
import Company from "../models/Company.js";
import Employee from "../../employees/models/Employee.js";
import { wrap } from "../../../shared/utils/wrap.js";

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const validateBusinessUnitData = (body = {}, isUpdate = false) => {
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

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return { error: "Business Unit name is required." };
    }
    if (body.name.trim().length > 180) {
      return { error: "Business Unit name cannot exceed 180 characters." };
    }
    data.name = body.name.trim();
  } else if (!isUpdate) {
    return { error: "Business Unit name is required." };
  }

  if (body.code !== undefined) {
    if (typeof body.code !== "string") {
      return { error: "Business Unit code must be valid text." };
    }
    if (body.code.trim().length > 30) {
      return { error: "Business Unit code cannot exceed 30 characters." };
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

  if (body.head !== undefined) {
    if (body.head === null || body.head === "") {
      data.head = null;
    } else if (!isValidId(body.head)) {
      return { error: "Invalid Business Unit head employee ID." };
    } else {
      data.head = body.head;
    }
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") {
      return { error: "isActive must be true or false." };
    }
    data.isActive = body.isActive;
  }

  return { data };
};

const validateCompany = async (companyId) => {
  const company = await Company.findOne({
    _id: companyId,
    isActive: true,
  });

  if (!company) {
    return {
      error: "Selected company does not exist or is inactive.",
    };
  }

  return { company };
};

const validateBusinessUnitHead = async (headId, companyId) => {
  if (!headId) return { employee: null };

  const employee = await Employee.findOne({
    _id: headId,
    employmentStatus: { $in: ["active", "probation"] },
  }).select("_id company");

  if (!employee) {
    return {
      error: "Business Unit head must be an active or probation employee.",
    };
  }

  if (
    employee.company &&
    employee.company.toString() !== companyId.toString()
  ) {
    return {
      error: "Business Unit head must belong to the selected company.",
    };
  }

  return { employee };
};

const handleDuplicateError = (error, res) => {
  if (error.code !== 11000) return false;

  res.status(409).json({
    message: "A Business Unit with this name or code already exists in this company.",
  });

  return true;
};

// =====================================
// CREATE BUSINESS UNIT — HR
// =====================================

export const createBusinessUnit = wrap(async (req, res) => {
  const { data, error } = validateBusinessUnitData(req.body);

  if (error) {
    return res.status(400).json({ message: error });
  }

  const companyValidation = await validateCompany(data.company);

  if (companyValidation.error) {
    return res.status(400).json({
      message: companyValidation.error,
    });
  }

  if (data.head) {
    const headValidation = await validateBusinessUnitHead(
      data.head,
      data.company
    );

    if (headValidation.error) {
      return res.status(400).json({
        message: headValidation.error,
      });
    }
  }

  try {
    const businessUnit = await BusinessUnit.create({
      ...data,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      message: "Business Unit created successfully.",
      businessUnit,
    });
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }
});

// =====================================
// LIST BUSINESS UNITS — HR
// =====================================

export const listBusinessUnits = wrap(async (req, res) => {
  const filter = {};

  if (req.query.company && isValidId(req.query.company)) {
    filter.company = req.query.company;
  } else if (req.query.company) {
    return res.status(400).json({
      message: "Invalid company ID.",
    });
  }

  if (req.query.status === "active") {
    filter.isActive = true;
  } else if (req.query.status === "inactive") {
    filter.isActive = false;
  }

  const businessUnits = await BusinessUnit.find(filter)
    .populate("company", "name code")
    .populate("head", "name email employeeId")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email")
    .sort({ name: 1 })
    .limit(500)
    .lean();

  return res.json({
    count: businessUnits.length,
    businessUnits,
  });
});

// =====================================
// GET BUSINESS UNIT — HR
// =====================================

export const getBusinessUnit = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Business Unit ID.",
    });
  }

  const businessUnit = await BusinessUnit.findById(id)
    .populate("company", "name code")
    .populate("head", "name email employeeId")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email");

  if (!businessUnit) {
    return res.status(404).json({
      message: "Business Unit not found.",
    });
  }

  return res.json({ businessUnit });
});

// =====================================
// UPDATE BUSINESS UNIT — HR
// =====================================

export const updateBusinessUnit = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Business Unit ID.",
    });
  }

  const businessUnit = await BusinessUnit.findById(id);

  if (!businessUnit) {
    return res.status(404).json({
      message: "Business Unit not found.",
    });
  }

  const { data, error } = validateBusinessUnitData(req.body, true);

  if (error) {
    return res.status(400).json({ message: error });
  }

  if (Object.keys(data).length === 0) {
    return res.status(400).json({
      message: "No valid Business Unit changes provided.",
    });
  }

  const companyId = data.company || businessUnit.company;

  const companyValidation = await validateCompany(companyId);

  if (companyValidation.error) {
    return res.status(400).json({
      message: companyValidation.error,
    });
  }

  const headId =
    data.head !== undefined ? data.head : businessUnit.head;

  if (headId) {
    const headValidation = await validateBusinessUnitHead(
      headId,
      companyId
    );

    if (headValidation.error) {
      return res.status(400).json({
        message: headValidation.error,
      });
    }
  }

  Object.assign(businessUnit, data);
  businessUnit.updatedBy = req.user._id;

  try {
    await businessUnit.save();
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }

  return res.json({
    message: "Business Unit updated successfully.",
    businessUnit,
  });
});

// =====================================
// UPDATE BUSINESS UNIT STATUS — HR
// =====================================

export const updateBusinessUnitStatus = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Business Unit ID.",
    });
  }

  if (typeof req.body.isActive !== "boolean") {
    return res.status(400).json({
      message: "isActive must be true or false.",
    });
  }

  const businessUnit = await BusinessUnit.findById(id);

  if (!businessUnit) {
    return res.status(404).json({
      message: "Business Unit not found.",
    });
  }

  if (req.body.isActive) {
    const companyValidation = await validateCompany(
      businessUnit.company
    );

    if (companyValidation.error) {
      return res.status(400).json({
        message: companyValidation.error,
      });
    }
  }

  businessUnit.isActive = req.body.isActive;
  businessUnit.updatedBy = req.user._id;

  await businessUnit.save();

  return res.json({
    message: req.body.isActive
      ? "Business Unit activated successfully."
      : "Business Unit deactivated successfully.",
    businessUnit,
  });
});
