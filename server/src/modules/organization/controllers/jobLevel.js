
import mongoose from "mongoose";

import JobLevel from "../models/JobLevel.js";
import Company from "../models/Company.js";
import { wrap } from "../../../shared/utils/wrap.js";

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const validateJobLevelData = (body = {}, isUpdate = false) => {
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

  if (body.code !== undefined) {
    if (typeof body.code !== "string" || !body.code.trim()) {
      return { error: "Job Level code is required." };
    }
    if (body.code.trim().length > 30) {
      return { error: "Job Level code cannot exceed 30 characters." };
    }
    data.code = body.code.trim().toUpperCase();
  } else if (!isUpdate) {
    return { error: "Job Level code is required." };
  }

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return { error: "Job Level name is required." };
    }
    if (body.name.trim().length > 180) {
      return { error: "Job Level name cannot exceed 180 characters." };
    }
    data.name = body.name.trim();
  } else if (!isUpdate) {
    return { error: "Job Level name is required." };
  }

  if (body.rank !== undefined) {
    const rank = Number(body.rank);

    if (
      body.rank === "" ||
      body.rank === null ||
      !Number.isInteger(rank) ||
      rank < 1
    ) {
      return { error: "Job Level rank must be a positive integer." };
    }

    data.rank = rank;
  } else if (!isUpdate) {
    return { error: "Job Level rank is required." };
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

const validateCompany = async (companyId) => {
  const company = await Company.findOne({
    _id: companyId,
    isActive: true,
  }).select("_id");

  if (!company) {
    return {
      error: "Selected company does not exist or is inactive.",
    };
  }

  return { company };
};

const handleDuplicateError = (error, res) => {
  if (error.code !== 11000) return false;

  res.status(409).json({
    message: "A Job Level with this code or rank already exists in this company.",
  });

  return true;
};

// =====================================
// CREATE JOB LEVEL — HR
// =====================================

export const createJobLevel = wrap(async (req, res) => {
  const { data, error } = validateJobLevelData(req.body);

  if (error) {
    return res.status(400).json({ message: error });
  }

  const companyValidation = await validateCompany(data.company);

  if (companyValidation.error) {
    return res.status(400).json({
      message: companyValidation.error,
    });
  }

  try {
    const jobLevel = await JobLevel.create({
      ...data,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      message: "Job Level created successfully.",
      jobLevel,
    });
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }
});

// =====================================
// LIST JOB LEVELS — HR
// =====================================

export const listJobLevels = wrap(async (req, res) => {
  const filter = {};

  if (req.query.company !== undefined) {
    if (!isValidId(req.query.company)) {
      return res.status(400).json({
        message: "Invalid company ID.",
      });
    }
    filter.company = req.query.company;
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

  const jobLevels = await JobLevel.find(filter)
    .populate("company", "name code")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email")
    .sort({ rank: 1 })
    .limit(500)
    .lean();

  return res.json({
    count: jobLevels.length,
    jobLevels,
  });
});

// =====================================
// GET JOB LEVEL — HR
// =====================================

export const getJobLevel = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Job Level ID.",
    });
  }

  const jobLevel = await JobLevel.findById(id)
    .populate("company", "name code")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email");

  if (!jobLevel) {
    return res.status(404).json({
      message: "Job Level not found.",
    });
  }

  return res.json({ jobLevel });
});

// =====================================
// UPDATE JOB LEVEL — HR
// =====================================

export const updateJobLevel = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Job Level ID.",
    });
  }

  const jobLevel = await JobLevel.findById(id);

  if (!jobLevel) {
    return res.status(404).json({
      message: "Job Level not found.",
    });
  }

  const { data, error } = validateJobLevelData(req.body, true);

  if (error) {
    return res.status(400).json({ message: error });
  }

  if (Object.keys(data).length === 0) {
    return res.status(400).json({
      message: "No valid Job Level changes provided.",
    });
  }

  const companyId = data.company || jobLevel.company;

  const companyValidation = await validateCompany(companyId);

  if (companyValidation.error) {
    return res.status(400).json({
      message: companyValidation.error,
    });
  }

  Object.assign(jobLevel, data);
  jobLevel.updatedBy = req.user._id;

  try {
    await jobLevel.save();
  } catch (error) {
    if (handleDuplicateError(error, res)) return;
    throw error;
  }

  return res.json({
    message: "Job Level updated successfully.",
    jobLevel,
  });
});

// =====================================
// UPDATE JOB LEVEL STATUS — HR
// =====================================

export const updateJobLevelStatus = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid Job Level ID.",
    });
  }

  if (typeof req.body.isActive !== "boolean") {
    return res.status(400).json({
      message: "isActive must be true or false.",
    });
  }

  const jobLevel = await JobLevel.findById(id);

  if (!jobLevel) {
    return res.status(404).json({
      message: "Job Level not found.",
    });
  }

  if (req.body.isActive) {
    const companyValidation = await validateCompany(jobLevel.company);

    if (companyValidation.error) {
      return res.status(400).json({
        message: companyValidation.error,
      });
    }
  }

  jobLevel.isActive = req.body.isActive;
  jobLevel.updatedBy = req.user._id;

  await jobLevel.save();

  return res.json({
    message: req.body.isActive
      ? "Job Level activated successfully."
      : "Job Level deactivated successfully.",
    jobLevel,
  });
});
