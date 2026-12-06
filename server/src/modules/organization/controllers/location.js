
import mongoose from "mongoose";

import Location, { LOCATION_TYPES } from "../models/Location.js";
import Company from "../models/Company.js";
import BusinessUnit from "../models/BusinessUnit.js";
import Employee from "../../employees/models/Employee.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { placeErrors } from "../services/placeCheck.js";

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const ADDRESS_FIELDS = [
  "addressLine1",
  "addressLine2",
  "city",
  "district",
  "locality",
  "state",
  "postalCode",
  "country",
];

const validateLocationData = (body = {}, isUpdate = false) => {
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

  if (body.businessUnit !== undefined) {
    if (body.businessUnit === null || body.businessUnit === "") {
      data.businessUnit = null;
    } else if (!isValidId(body.businessUnit)) {
      return { error: "Invalid Business Unit ID." };
    } else {
      data.businessUnit = body.businessUnit;
    }
  }

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return { error: "Location name is required." };
    }
    if (body.name.trim().length > 180) {
      return { error: "Location name cannot exceed 180 characters." };
    }
    data.name = body.name.trim();
  } else if (!isUpdate) {
    return { error: "Location name is required." };
  }

  if (body.code !== undefined) {
    if (typeof body.code !== "string") {
      return { error: "Location code must be valid text." };
    }
    if (body.code.trim().length > 30) {
      return { error: "Location code cannot exceed 30 characters." };
    }
    data.code = body.code.trim()
      ? body.code.trim().toUpperCase()
      : undefined;
  }

  if (body.type !== undefined) {
    if (!LOCATION_TYPES.includes(body.type)) {
      return {
        error: `Location type must be one of: ${LOCATION_TYPES.join(", ")}.`,
      };
    }
    data.type = body.type;
  }

  if (body.address !== undefined) {
    if (
      !body.address ||
      typeof body.address !== "object" ||
      Array.isArray(body.address)
    ) {
      return { error: "Address must be a valid object." };
    }

    const address = {};

    for (const field of ADDRESS_FIELDS) {
      if (body.address[field] === undefined) continue;

      if (typeof body.address[field] !== "string") {
        return {
          error: `Address ${field} must be valid text.`,
        };
      }

      const maxLength = field === "addressLine1" || field === "addressLine2"
        ? 250
        : 100;

      if (body.address[field].trim().length > maxLength) {
        return {
          error: `Address ${field} cannot exceed ${maxLength} characters.`,
        };
      }

      address[field] = body.address[field].trim();
    }

    // Place fields: letters only (names from the PIN directory excepted).
    const placeProblem = Object.values(placeErrors({ ...address, pin: address.postalCode }))[0];
    if (placeProblem) return { error: placeProblem };

    data.address = address;
  }

  if (body.coordinates !== undefined) {
    if (
      !body.coordinates ||
      typeof body.coordinates !== "object" ||
      Array.isArray(body.coordinates)
    ) {
      return { error: "Coordinates must be a valid object." };
    }

    const coordinates = {};

    for (const field of ["latitude", "longitude"]) {
      if (body.coordinates[field] === undefined) continue;

      const value = body.coordinates[field];

      if (value === null || value === "") {
        coordinates[field] = null;
        continue;
      }

      const number = Number(value);

      if (!Number.isFinite(number)) {
        return {
          error: `${field} must be a valid number.`,
        };
      }

      const min = field === "latitude" ? -90 : -180;
      const max = field === "latitude" ? 90 : 180;

      if (number < min || number > max) {
        return {
          error: `${field} must be between ${min} and ${max}.`,
        };
      }

      coordinates[field] = number;
    }

    data.coordinates = coordinates;
  }

  if (body.contactPerson !== undefined) {
    if (body.contactPerson === null || body.contactPerson === "") {
      data.contactPerson = null;
    } else if (!isValidId(body.contactPerson)) {
      return { error: "Invalid contact person employee ID." };
    } else {
      data.contactPerson = body.contactPerson;
    }
  }

  if (body.phone !== undefined) {
    if (typeof body.phone !== "string") {
      return { error: "Phone must be valid text." };
    }
    if (body.phone.trim().length > 30) {
      return { error: "Phone cannot exceed 30 characters." };
    }
    data.phone = body.phone.trim();
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") {
      return { error: "isActive must be true or false." };
    }
    data.isActive = body.isActive;
  }

  return { data };
};

const validateCompanyAndBusinessUnit = async (
  companyId,
  businessUnitId
) => {
  const company = await Company.findOne({
    _id: companyId,
    isActive: true,
  }).select("_id");

  if (!company) {
    return {
      error: "Selected company does not exist or is inactive.",
    };
  }

  if (businessUnitId) {
    const businessUnit = await BusinessUnit.findOne({
      _id: businessUnitId,
      company: companyId,
      isActive: true,
    }).select("_id");

    if (!businessUnit) {
      return {
        error: "Selected Business Unit does not belong to this active company.",
      };
    }
  }

  return { error: null };
};

const validateContactPerson = async (
  contactPersonId,
  companyId,
  businessUnitId
) => {
  if (!contactPersonId) return { error: null };

  const employee = await Employee.findOne({
    _id: contactPersonId,
    employmentStatus: { $in: ["active", "probation"] },
  }).select("_id company businessUnitId");

  if (!employee) {
    return {
      error: "Contact person must be an active or probation employee.",
    };
  }

  if (
    employee.company &&
    employee.company.toString() !== companyId.toString()
  ) {
    return {
      error: "Contact person must belong to the selected company.",
    };
  }

  if (
    businessUnitId &&
    employee.businessUnitId &&
    employee.businessUnitId.toString() !== businessUnitId.toString()
  ) {
    return {
      error: "Contact person must belong to the selected Business Unit.",
    };
  }

  return { error: null };
};

const handleDuplicateError = (error, res) => {
  if (error.code !== 11000) return false;

  res.status(409).json({
    message: "A Location with this name or code already exists in this company.",
  });

  return true;
};

// =====================================
// CREATE LOCATION — HR
// =====================================

export const createLocation = wrap(async (req, res) => {
  const { data, error } = validateLocationData(req.body);

  if (error) {
    return res.status(400).json({ message: error });
  }

  const scopeValidation = await validateCompanyAndBusinessUnit(
    data.company,
    data.businessUnit
  );

  if (scopeValidation.error) {
    return res.status(400).json({
      message: scopeValidation.error,
    });
  }

  if (data.contactPerson) {
    const contactValidation = await validateContactPerson(
      data.contactPerson,
      data.company,
      data.businessUnit
    );

    if (contactValidation.error) {
      return res.status(400).json({
        message: contactValidation.error,
      });
    }
  }

  try {
    const location = await Location.create({
      ...data,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      message: "Location created successfully.",
      location,
    });
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }
});

// =====================================
// LIST LOCATIONS — HR
// =====================================

export const listLocations = wrap(async (req, res) => {
  const filter = {};

  for (const field of ["company", "businessUnit"]) {
    if (req.query[field] === undefined) continue;

    if (req.query[field] === "null" && field === "businessUnit") {
      filter[field] = null;
    } else if (!isValidId(req.query[field])) {
      return res.status(400).json({
        message: `Invalid ${field} filter.`,
      });
    } else {
      filter[field] = req.query[field];
    }
  }

  if (req.query.type !== undefined) {
    if (!LOCATION_TYPES.includes(req.query.type)) {
      return res.status(400).json({
        message: "Invalid location type filter.",
      });
    }
    filter.type = req.query.type;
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

  const locations = await Location.find(filter)
    .populate("company", "name code")
    .populate("businessUnit", "name code")
    .populate("contactPerson", "name email employeeId")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email")
    .sort({ name: 1 })
    .limit(500)
    .lean();

  return res.json({
    count: locations.length,
    locations,
  });
});

// =====================================
// GET LOCATION — HR
// =====================================

export const getLocation = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Location ID.",
    });
  }

  const location = await Location.findById(id)
    .populate("company", "name code")
    .populate("businessUnit", "name code")
    .populate("contactPerson", "name email employeeId")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email");

  if (!location) {
    return res.status(404).json({
      message: "Location not found.",
    });
  }

  return res.json({ location });
});

// =====================================
// UPDATE LOCATION — HR
// =====================================

export const updateLocation = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Location ID.",
    });
  }

  const location = await Location.findById(id);

  if (!location) {
    return res.status(404).json({
      message: "Location not found.",
    });
  }

  const { data, error } = validateLocationData(req.body, true);

  if (error) {
    return res.status(400).json({ message: error });
  }

  if (Object.keys(data).length === 0) {
    return res.status(400).json({
      message: "No valid Location changes provided.",
    });
  }

  const companyId = data.company || location.company;

  const businessUnitId =
    data.businessUnit !== undefined
      ? data.businessUnit
      : location.businessUnit;

  const contactPersonId =
    data.contactPerson !== undefined
      ? data.contactPerson
      : location.contactPerson;

  const scopeValidation = await validateCompanyAndBusinessUnit(
    companyId,
    businessUnitId
  );

  if (scopeValidation.error) {
    return res.status(400).json({
      message: scopeValidation.error,
    });
  }

  if (contactPersonId) {
    const contactValidation = await validateContactPerson(
      contactPersonId,
      companyId,
      businessUnitId
    );

    if (contactValidation.error) {
      return res.status(400).json({
        message: contactValidation.error,
      });
    }
  }

  if (data.address) {
    data.address = {
      ...location.address?.toObject?.(),
      ...data.address,
    };
  }

  if (data.coordinates) {
    data.coordinates = {
      ...location.coordinates?.toObject?.(),
      ...data.coordinates,
    };
  }

  Object.assign(location, data);
  location.updatedBy = req.user._id;

  try {
    await location.save();
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }

  return res.json({
    message: "Location updated successfully.",
    location,
  });
});

// =====================================
// UPDATE LOCATION STATUS — HR
// =====================================

export const updateLocationStatus = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Location ID.",
    });
  }

  if (typeof req.body.isActive !== "boolean") {
    return res.status(400).json({
      message: "isActive must be true or false.",
    });
  }

  const location = await Location.findById(id);

  if (!location) {
    return res.status(404).json({
      message: "Location not found.",
    });
  }

  if (req.body.isActive) {
    const scopeValidation = await validateCompanyAndBusinessUnit(
      location.company,
      location.businessUnit
    );

    if (scopeValidation.error) {
      return res.status(400).json({
        message: scopeValidation.error,
      });
    }
  }

  location.isActive = req.body.isActive;
  location.updatedBy = req.user._id;

  await location.save();

  return res.json({
    message: req.body.isActive
      ? "Location activated successfully."
      : "Location deactivated successfully.",
    location,
  });
});
