
import mongoose from "mongoose";

import {
  createTransferDraft,
  submitTransferForApproval,
  reviewTransferRequest,
  cancelTransferRequest,
  applyApprovedTransfer,
  listEmployeeTransfers as fetchEmployeeTransfers,
  getEmployeeTransferById,
} from "../services/employeeTransferService.js";

import { wrap } from "../../../shared/utils/wrap.js";

const isValidId = (id) =>
  mongoose.Types.ObjectId.isValid(id);

// =====================================
// CREATE TRANSFER DRAFT — HR
// =====================================


export const createEmployeeTransfer = wrap(async (req, res) => {
  const {
    employeeId,
    to,
    effectiveDate,
    reason,
    backdatedReason,
    transferType,
    notes,
  } = req.body;

  if (!isValidId(employeeId)) {
    return res.status(400).json({
      message: "Invalid employee ID.",
    });
  }

  if (!to || typeof to !== "object" || Array.isArray(to)) {
    return res.status(400).json({
      message: "Destination assignment is required.",
    });
  }

  const transfer = await createTransferDraft({
    employeeId,
    to,
    effectiveDate,
    reason,
    backdatedReason,
    transferType,
    requestedBy: req.user._id,
    notes,
  });

  return res.status(201).json({
    message: "Employee transfer draft created successfully.",
    transfer,
  });
});

// =====================================
// SUBMIT TRANSFER FOR APPROVAL — HR
// =====================================

export const submitEmployeeTransfer = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid transfer ID.",
    });
  }

  const transfer = await submitTransferForApproval({
    transferId: id,
    submittedBy: req.user._id,
  });

  return res.json({
    message: "Employee transfer submitted for approval.",
    transfer,
  });
});

// =====================================
// REVIEW TRANSFER — HR
// =====================================

export const reviewEmployeeTransfer = wrap(async (req, res) => {
  const { id } = req.params;
  const { decision, rejectionReason } = req.body;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid transfer ID.",
    });
  }

  if (!["Approved", "Rejected"].includes(decision)) {
    return res.status(400).json({
      message: "Decision must be Approved or Rejected.",
    });
  }

  const transfer = await reviewTransferRequest({
    transferId: id,
    reviewedBy: req.user._id,
    decision,
    rejectionReason,
  });

  return res.json({
    message: decision === "Approved"
      ? "Employee transfer approved successfully."
      : "Employee transfer rejected successfully.",
    transfer,
  });
});

// =====================================
// CANCEL TRANSFER — HR
// =====================================

export const cancelEmployeeTransfer = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid transfer ID.",
    });
  }

  const transfer = await cancelTransferRequest({
    transferId: id,
    cancelledBy: req.user._id,
  });

  return res.json({
    message: "Employee transfer cancelled successfully.",
    transfer,
  });
});

// =====================================
// APPLY APPROVED TRANSFER — HR
// =====================================

export const applyEmployeeTransfer = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid transfer ID.",
    });
  }

  const transfer = await applyApprovedTransfer({
    transferId: id,
    appliedBy: req.user._id,
  });

  return res.json({
    message: "Employee transfer applied successfully.",
    transfer,
  });
});


export const listEmployeeTransfers = wrap(async (req, res) => {
  const {
    employeeId,
    status,
    transferType,
    page,
    limit,
  } = req.query;

  const result = await fetchEmployeeTransfers({
    employeeId,
    status,
    transferType,
    page,
    limit,
  });

  return res.json(result);
});

// =====================================
// GET EMPLOYEE TRANSFER — HR
// =====================================

export const getEmployeeTransfer = wrap(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      message: "Invalid transfer ID.",
    });
  }

  const transfer = await getEmployeeTransferById(id);

  return res.json({ transfer });
});
