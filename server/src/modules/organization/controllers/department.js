
import mongoose from "mongoose";

import Department from "../models/Department.js";
import Company from "../models/Company.js";
import BusinessUnit from "../models/BusinessUnit.js";
import Employee from "../../employees/models/Employee.js";
import { wrap } from "../../../shared/utils/wrap.js";

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const validateDepartmentData = (body = {}, isUpdate = false) => {
  const data = {};

  if (!isUpdate && !body.company) {
    return { error: "Company is required." };
  }

  if (!isUpdate && !body.businessUnit) {
    return { error: "Business Unit is required." };
  }

  for (const field of ["company", "businessUnit"]) {
    if (body[field] === undefined) continue;

    if (!isValidId(body[field])) {
      return { error: `Invalid ${field} ID.` };
    }

    data[field] = body[field];
  }

  if (body.parentDepartment !== undefined) {
    if (body.parentDepartment === null || body.parentDepartment === "") {
      data.parentDepartment = null;
    } else if (!isValidId(body.parentDepartment)) {
      return { error: "Invalid parent Department ID." };
    } else {
      data.parentDepartment = body.parentDepartment;
    }
  }

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return { error: "Department name is required." };
    }

    if (body.name.trim().length > 180) {
      return { error: "Department name cannot exceed 180 characters." };
    }

    data.name = body.name.trim();
  } else if (!isUpdate) {
    return { error: "Department name is required." };
  }

  if (body.code !== undefined) {
    if (typeof body.code !== "string") {
      return { error: "Department code must be valid text." };
    }

    if (body.code.trim().length > 30) {
      return { error: "Department code cannot exceed 30 characters." };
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
      return { error: "Invalid Department head employee ID." };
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

const validateCompanyAndBusinessUnit = async (companyId, businessUnitId) => {
  const company = await Company.findOne({
    _id: companyId,
    isActive: true,
  });

  if (!company) {
    return { error: "Selected company does not exist or is inactive." };
  }

  const businessUnit = await BusinessUnit.findOne({
    _id: businessUnitId,
    company: companyId,
    isActive: true,
  });

  if (!businessUnit) {
    return {
      error: "Selected Business Unit is inactive or does not belong to the selected company.",
    };
  }

  return { company, businessUnit };
};

const validateParentDepartment = async (
  parentId,
  companyId,
  businessUnitId,
  currentDepartmentId = null
) => {
  if (!parentId) return { parent: null };

  if (
    currentDepartmentId &&
    parentId.toString() === currentDepartmentId.toString()
  ) {
    return {
      error: "A Department cannot be its own parent.",
    };
  }

  const parent = await Department.findOne({
    _id: parentId,
    company: companyId,
    businessUnit: businessUnitId,
    isActive: true,
  });

  if (!parent) {
    return {
      error: "Parent Department must be active and belong to the same company and Business Unit.",
    };
  }

  if (parent.parentDepartment) {
    return {
      error: "A sub-department cannot have another sub-department beneath it.",
    };
  }

  return { parent };
};

const validateDepartmentHead = async (
  headId,
  companyId,
  businessUnitId
) => {
  if (!headId) return { employee: null };

  const employee = await Employee.findOne({
    _id: headId,
    employmentStatus: { $in: ["active", "probation"] },
  }).select("_id company businessUnitId");

  if (!employee) {
    return {
      error: "Department head must be an active or probation employee.",
    };
  }

  if (
    employee.company &&
    employee.company.toString() !== companyId.toString()
  ) {
    return {
      error: "Department head must belong to the selected company.",
    };
  }

  if (
    employee.businessUnitId &&
    employee.businessUnitId.toString() !== businessUnitId.toString()
  ) {
    return {
      error: "Department head must belong to the selected Business Unit.",
    };
  }

  return { employee };
};

const handleDuplicateError = (error, res) => {
  if (error.code !== 11000) return false;

  res.status(409).json({
    message: "A Department with this name or code already exists in this Business Unit and parent.",
  });

  return true;
};

// =====================================
// CREATE DEPARTMENT — HR
// =====================================

export const createDepartment = wrap(async (req, res) => {
  const { data, error } = validateDepartmentData(req.body);

  if (error) {
    return res.status(400).json({ message: error });
  }

  const organizationValidation = await validateCompanyAndBusinessUnit(
    data.company,
    data.businessUnit
  );

  if (organizationValidation.error) {
    return res.status(400).json({
      message: organizationValidation.error,
    });
  }

  const parentValidation = await validateParentDepartment(
    data.parentDepartment,
    data.company,
    data.businessUnit
  );

  if (parentValidation.error) {
    return res.status(400).json({
      message: parentValidation.error,
    });
  }

  if (data.head) {
    const headValidation = await validateDepartmentHead(
      data.head,
      data.company,
      data.businessUnit
    );

    if (headValidation.error) {
      return res.status(400).json({
        message: headValidation.error,
      });
    }
  }

  try {
    const department = await Department.create({
      ...data,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      message: "Department created successfully.",
      department,
    });
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }
});

// =====================================
// LIST DEPARTMENTS — HR
// =====================================

export const listDepartments = wrap(async (req, res) => {
  const filter = {};

  for (const field of ["company", "businessUnit", "parentDepartment"]) {
    if (req.query[field] === undefined) continue;

    if (field === "parentDepartment" && req.query[field] === "null") {
      filter.parentDepartment = null;
      continue;
    }

    if (!isValidId(req.query[field])) {
      return res.status(400).json({
        message: `Invalid ${field} ID.`,
      });
    }

    filter[field] = req.query[field];
  }

  if (req.query.status === "active") {
    filter.isActive = true;
  } else if (req.query.status === "inactive") {
    filter.isActive = false;
  }

  const departments = await Department.find(filter)
    .populate("company", "name code")
    .populate("businessUnit", "name code")
    .populate("parentDepartment", "name code")
    .populate("head", "name email employeeId")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email")
    .sort({ name: 1 })
    .limit(1000)
    .lean();

  return res.json({
    count: departments.length,
    departments,
  });
});

// =====================================
// GET DEPARTMENT — HR
// =====================================

export const getDepartment = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Department ID.",
    });
  }

  const department = await Department.findById(id)
    .populate("company", "name code")
    .populate("businessUnit", "name code")
    .populate("parentDepartment", "name code")
    .populate("head", "name email employeeId")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email");

  if (!department) {
    return res.status(404).json({
      message: "Department not found.",
    });
  }

  return res.json({ department });
});

// =====================================
// UPDATE DEPARTMENT — HR
// =====================================

export const updateDepartment = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Department ID.",
    });
  }

  const department = await Department.findById(id);

  if (!department) {
    return res.status(404).json({
      message: "Department not found.",
    });
  }

  const { data, error } = validateDepartmentData(req.body, true);

  if (error) {
    return res.status(400).json({ message: error });
  }

  if (Object.keys(data).length === 0) {
    return res.status(400).json({
      message: "No valid Department changes provided.",
    });
  }

  const companyId = data.company || department.company;
  const businessUnitId = data.businessUnit || department.businessUnit;
  const parentId =
    data.parentDepartment !== undefined
      ? data.parentDepartment
      : department.parentDepartment;

  const organizationValidation = await validateCompanyAndBusinessUnit(
    companyId,
    businessUnitId
  );

  if (organizationValidation.error) {
    return res.status(400).json({
      message: organizationValidation.error,
    });
  }

  const parentValidation = await validateParentDepartment(
    parentId,
    companyId,
    businessUnitId,
    department._id
  );

  if (parentValidation.error) {
    return res.status(400).json({
      message: parentValidation.error,
    });
  }

  const headId = data.head !== undefined ? data.head : department.head;

  if (headId) {
    const headValidation = await validateDepartmentHead(
      headId,
      companyId,
      businessUnitId
    );

    if (headValidation.error) {
      return res.status(400).json({
        message: headValidation.error,
      });
    }
  }

  Object.assign(department, data);
  department.updatedBy = req.user._id;

  try {
    await department.save();
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }

  return res.json({
    message: "Department updated successfully.",
    department,
  });
});

// =====================================
// UPDATE DEPARTMENT STATUS — HR
// =====================================

export const updateDepartmentStatus = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Department ID.",
    });
  }

  if (typeof req.body.isActive !== "boolean") {
    return res.status(400).json({
      message: "isActive must be true or false.",
    });
  }

  const department = await Department.findById(id);

  if (!department) {
    return res.status(404).json({
      message: "Department not found.",
    });
  }

  if (req.body.isActive) {
    const organizationValidation = await validateCompanyAndBusinessUnit(
      department.company,
      department.businessUnit
    );

    if (organizationValidation.error) {
      return res.status(400).json({
        message: organizationValidation.error,
      });
    }
  }

  department.isActive = req.body.isActive;
  department.updatedBy = req.user._id;

  await department.save();

  return res.json({
    message: req.body.isActive
      ? "Department activated successfully."
      : "Department deactivated successfully.",
    department,
  });
});
