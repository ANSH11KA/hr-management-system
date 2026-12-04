import mongoose from "mongoose";

import Company from "../models/Company.js";
import BusinessUnit from "../models/BusinessUnit.js";
import Department from "../models/Department.js";
import Designation from "../models/Designation.js";
import JobLevel from "../models/JobLevel.js";
import Location from "../models/Location.js";
import Employee from "../../employees/models/Employee.js";

const ACTIVE_EMPLOYEE_STATUSES = ["active", "probation"];

const hasValue = (value) =>
  value !== undefined &&
  value !== null &&
  String(value).trim() !== "";

const normalizeId = (value) =>
  hasValue(value) ? String(value).trim() : null;

const parseProjectManagers = (value) => {
  if (value === undefined || value === null || value === "") {
    return [];
  }

  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }

  if (!Array.isArray(value)) {
    return null;
  }

  return [
    ...new Set(
      value.filter(hasValue).map((id) => String(id).trim())
    ),
  ];
};

export const validateEmployeeOrganization = async (
  input = {},
  employeeId = null,
  session = null
) => {
  const values = {
    company: normalizeId(input.company),
    businessUnitId: normalizeId(input.businessUnitId),
    departmentId: normalizeId(input.departmentId),
    subDepartmentId: normalizeId(input.subDepartmentId),
    designationId: normalizeId(input.designationId),
    jobLevelId: normalizeId(input.jobLevelId),
    locationId: normalizeId(input.locationId),
    functionalManager: normalizeId(input.functionalManager),
    projectManagers: parseProjectManagers(input.projectManagers),
    siteManager: normalizeId(input.siteManager),
  };

  if (values.projectManagers === null) {
    return {
      error: "Project managers must be provided as a valid array.",
      values: null,
    };
  }

  const referenceIds = {
    company: values.company,
    businessUnitId: values.businessUnitId,
    departmentId: values.departmentId,
    subDepartmentId: values.subDepartmentId,
    designationId: values.designationId,
    jobLevelId: values.jobLevelId,
    locationId: values.locationId,
    functionalManager: values.functionalManager,
    siteManager: values.siteManager,
  };

  for (const [field, id] of Object.entries(referenceIds)) {
    if (id && !mongoose.isValidObjectId(id)) {
      return {
        error: `Invalid ${field} reference.`,
        values: null,
      };
    }
  }

  for (const id of values.projectManagers) {
    if (!mongoose.isValidObjectId(id)) {
      return {
        error: "Invalid project manager reference.",
        values: null,
      };
    }
  }

  const hasOrganizationalAssignment = [
    values.businessUnitId,
    values.departmentId,
    values.subDepartmentId,
    values.designationId,
    values.jobLevelId,
    values.locationId,
  ].some(Boolean);

  if (hasOrganizationalAssignment && !values.company) {
    return {
      error: "Company is required when organizational details are selected.",
      values: null,
    };
  }

  if (values.departmentId && !values.businessUnitId) {
    return {
      error: "Select a business unit before selecting a department.",
      values: null,
    };
  }

  if (values.subDepartmentId && !values.departmentId) {
    return {
      error: "Select a department before selecting a sub-department.",
      values: null,
    };
  }

  if (values.company) {
    const company = await Company.findOne({
      _id: values.company,
      isActive: true,
    }).select("_id")
          .session(session || null);

    if (!company) {
      return {
        error: "Selected company does not exist or is inactive.",
        values: null,
      };
    }
  }

  if (values.businessUnitId) {
    const businessUnit = await BusinessUnit.findOne({
      _id: values.businessUnitId,
      company: values.company,
      isActive: true,
    }).select("_id")
       .session(session || null);

    if (!businessUnit) {
      return {
        error: "Selected business unit is invalid, inactive, or does not belong to the selected company.",
        values: null,
      };
    }
  }

  if (values.departmentId) {
    const department = await Department.findOne({
      _id: values.departmentId,
      company: values.company,
      businessUnit: values.businessUnitId,
      parentDepartment: null,
      isActive: true,
    }).select("_id")
          .session(session || null);

    if (!department) {
      return {
        error: "Selected department is invalid, inactive, or does not belong to the selected business unit.",
        values: null,
      };
    }
  }

  if (values.subDepartmentId) {
    const subDepartment = await Department.findOne({
      _id: values.subDepartmentId,
      company: values.company,
      businessUnit: values.businessUnitId,
      parentDepartment: values.departmentId,
      isActive: true,
    }).select("_id")
          .session(session || null);

    if (!subDepartment) {
      return {
        error: "Selected sub-department must be an active child of the selected department.",
        values: null,
      };
    }
  }

  if (values.designationId) {
    const designation = await Designation.findOne({
      _id: values.designationId,
      company: values.company,
      isActive: true,
    }).select("businessUnit department jobLevel");

    if (!designation) {
      return {
        error: "Selected designation does not exist, is inactive, or belongs to another company.",
        values: null,
      };
    }

    if (
      designation.businessUnit &&
      String(designation.businessUnit) !== values.businessUnitId
    ) {
      return {
        error: "Selected designation does not belong to the selected business unit.",
        values: null,
      };
    }

    if (
      designation.department &&
      ![
        values.departmentId,
        values.subDepartmentId,
      ].includes(String(designation.department))
    ) {
      return {
        error: "Selected designation does not belong to the selected department.",
        values: null,
      };
    }

    if (
      values.jobLevelId &&
      designation.jobLevel &&
      String(designation.jobLevel) !== values.jobLevelId
    ) {
      return {
        error: "Selected job level does not match the designation's configured job level.",
        values: null,
      };
    }
  }

  if (values.jobLevelId) {
    const jobLevel = await JobLevel.findOne({
      _id: values.jobLevelId,
      company: values.company,
      isActive: true,
    }).select("_id")
          .session(session || null);

    if (!jobLevel) {
      return {
        error: "Selected job level does not exist, is inactive, or belongs to another company.",
        values: null,
      };
    }
  }

  if (values.locationId) {
const location = await Location.findOne({
  _id: values.locationId,
  company: values.company,
  isActive: true,
})
  .select("businessUnit")
  .session(session || null);

    if (!location) {
      return {
        error: "Selected location does not exist, is inactive, or belongs to another company.",
        values: null,
      };
    }

    if (
      location.businessUnit &&
      String(location.businessUnit) !== values.businessUnitId
    ) {
      return {
        error: "Selected location does not belong to the selected business unit.",
        values: null,
      };
    }
  }

  const reportingIds = [
    values.functionalManager,
    values.siteManager,
    ...values.projectManagers,
  ].filter(Boolean);

  if (
    employeeId &&
    reportingIds.includes(String(employeeId))
  ) {
    return {
      error: "An employee cannot be their own functional, project, or site manager.",
      values: null,
    };
  }

  const uniqueReportingIds = [...new Set(reportingIds)];

  if (uniqueReportingIds.length > 0) {
    const activeEmployees = await Employee.find({
      _id: { $in: uniqueReportingIds },
      employmentStatus: { $in: ACTIVE_EMPLOYEE_STATUSES },
    }).select("_id")
          .session(session || null);

    const activeIds = new Set(
      activeEmployees.map((employee) => String(employee._id))
    );

    const invalidReportingId = uniqueReportingIds.find(
      (id) => !activeIds.has(id)
    );

    if (invalidReportingId) {
      return {
        error: "Every functional, project, and site manager must be an active or probation employee.",
        values: null,
      };
    }
  }

  return {
    error: null,
    values,
  };
};
