import mongoose from "mongoose";

import Company from "../models/Company.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { ENTITY_TYPES } from "../utils/companyProfileConstants.js";
import {
  getCompanyResponse,
  listCompaniesWithProfile,
  migrateEmbeddedAddress,
} from "../services/companyProfileService.js";

const validateCompanyData = (body = {}, isUpdate = false) => {
  const data = {};

  const fields = {
    name: 180,
    legalName: 200,
    code: 30,
    industry: 100,
    registrationNumber: 100,
    contactEmail: 180,
    phone: 30,
    website: 200,
    logo: 500,
    timezone: 100,
    currency: 3,
  };

  for (const [field, maxLength] of Object.entries(fields)) {
    if (body[field] === undefined) {
      if (!isUpdate && field === "name") {
        return { error: "Company name is required." };
      }
      continue;
    }

    if (typeof body[field] !== "string") {
      return { error: `${field} must be valid text.` };
    }

    let value = body[field].trim();

    if (value.length > maxLength) {
      return {
        error: `${field} must not exceed ${maxLength} characters.`,
      };
    }

    if (field === "name" && !value) {
      return { error: "Company name is required." };
    }

    if (field === "code") {
      value = value ? value.toUpperCase() : undefined;
    }

    if (field === "contactEmail") {
      value = value.toLowerCase();

      if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        return { error: "Please provide a valid contact email." };
      }
    }

    if (field === "currency") {
      value = value.toUpperCase();

      if (value && !/^[A-Z]{3}$/.test(value)) {
        return {
          error: "Currency must be a valid 3-letter currency code.",
        };
      }
    }

    if (field === "website" && value) {
      try {
        const url = new URL(
          /^https?:\/\//i.test(value) ? value : `https://${value}`
        );

        if (!["http:", "https:"].includes(url.protocol)) {
          throw new Error("Invalid protocol");
        }
      } catch {
        return { error: "Please provide a valid website URL." };
      }
    }

    data[field] = value;
  }

  if (body.address !== undefined) {
    if (
      !body.address ||
      typeof body.address !== "object" ||
      Array.isArray(body.address)
    ) {
      return { error: "Address must be a valid object." };
    }

    const addressFields = {
      addressLine1: 200,
      addressLine2: 200,
      city: 100,
      state: 100,
      postalCode: 20,
      country: 100,
    };

    data.address = {};

    for (const [field, maxLength] of Object.entries(addressFields)) {
      if (body.address[field] === undefined) continue;

      if (typeof body.address[field] !== "string") {
        return { error: `Address ${field} must be valid text.` };
      }

      const value = body.address[field].trim();

      if (value.length > maxLength) {
        return {
          error: `Address ${field} must not exceed ${maxLength} characters.`,
        };
      }

      data.address[field] = value;
    }
  }

  if (body.entityType !== undefined) {
    if (!ENTITY_TYPES.includes(body.entityType)) {
      return { error: "Please select a valid type of entity." };
    }

    data.entityType = body.entityType;
  } else if (!isUpdate) {
    return { error: "Type of entity is required." };
  }

  if (body.workingDays !== undefined) {
    if (
      !Array.isArray(body.workingDays) ||
      body.workingDays.some(
        (day) => !Number.isInteger(day) || day < 0 || day > 6
      )
    ) {
      return {
        error: "Working days must contain weekday numbers from 0 to 6.",
      };
    }

    data.workingDays = [...new Set(body.workingDays)].sort(
      (a, b) => a - b
    );
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") {
      return { error: "isActive must be true or false." };
    }

    data.isActive = body.isActive;
  }

  return { data };
};

const handleDuplicateError = (error, res) => {
  if (error.code !== 11000) return false;

  res.status(409).json({
    message: "A company with this name or code already exists.",
  });

  return true;
};

// =====================================
// CREATE COMPANY — HR
// =====================================

export const createCompany = wrap(async (req, res) => {
  const { data, error } = validateCompanyData(req.body);

  if (error) {
    return res.status(400).json({ message: error });
  }

  try {
    const company = await Company.create({
      ...data,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      message: "Company created successfully.",
      company: await getCompanyResponse(company._id),
    });
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }
});

// =====================================
// LIST COMPANIES — HR
// =====================================

export const listCompanies = wrap(async (req, res) => {
  const filter = {};

  if (req.query.status === "active") {
    filter.isActive = true;
  } else if (req.query.status === "inactive") {
    filter.isActive = false;
  }

  const companies = await listCompaniesWithProfile(filter);

  return res.json({
    count: companies.length,
    companies,
  });
});

// =====================================
// GET COMPANY — HR
// =====================================

export const getCompany = wrap(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({
      message: "Invalid company ID.",
    });
  }

  const company = await Company.findById(id);

  if (!company) {
    return res.status(404).json({
      message: "Company not found.",
    });
  }

  // Older companies: copy the embedded address into CompanyAddress once.
  await migrateEmbeddedAddress(company, req.user._id);

  return res.json({ company: await getCompanyResponse(id) });
});

// =====================================
// UPDATE COMPANY — HR
// =====================================

export const updateCompany = wrap(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({
      message: "Invalid company ID.",
    });
  }

  const { data, error } = validateCompanyData(req.body, true);

  if (error) {
    return res.status(400).json({ message: error });
  }

  if (Object.keys(data).length === 0) {
    return res.status(400).json({
      message: "No valid company changes provided.",
    });
  }

  const company = await Company.findById(id);

  if (!company) {
    return res.status(404).json({
      message: "Company not found.",
    });
  }

  // The embedded address is deprecated; addresses live in CompanyAddress.
  if (data.address) {
    return res.status(400).json({
      message: "Addresses are managed in the Legal & addresses section.",
    });
  }

  Object.assign(company, data, { updatedBy: req.user._id });

  try {
    await company.save();
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }

  return res.json({
    message: "Company updated successfully.",
    company: await getCompanyResponse(company._id),
  });
});

// =====================================
// UPDATE COMPANY STATUS — HR
// =====================================

export const updateCompanyStatus = wrap(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({
      message: "Invalid company ID.",
    });
  }

  if (typeof req.body.isActive !== "boolean") {
    return res.status(400).json({
      message: "isActive must be true or false.",
    });
  }

  const company = await Company.findById(id);

  if (!company) {
    return res.status(404).json({
      message: "Company not found.",
    });
  }

  company.isActive = req.body.isActive;

  // Keep the legal status in step with the active flag, without ever
  // overwriting "under_closure" or "struck_off" (set in Basic info).
  const currentStatus = company.companyStatus;
  if (!req.body.isActive) {
    if (!["under_closure", "struck_off"].includes(currentStatus)) {
      company.companyStatus = "inactive";
    }
  } else if (currentStatus === "inactive") {
    company.companyStatus = "active";
  }
  company.updatedBy = req.user._id;
  await company.save();

  return res.json({
    message: req.body.isActive
      ? "Company activated successfully."
      : "Company deactivated successfully.",
    company: await getCompanyResponse(company._id),
  });
});
