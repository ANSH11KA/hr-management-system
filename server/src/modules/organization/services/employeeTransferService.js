// Employee transfers: draft → submitted (Pending) → Approved / Rejected →
// Applied, or Cancelled by the requester while Draft or Pending. The rules
// are in transferRules.js; this file does the database work.

import mongoose from "mongoose";

import EmployeeTransfer from "../models/EmployeeTransfer.js";
import Employee from "../../employees/models/Employee.js";
import Department from "../models/Department.js";
import Designation from "../models/Designation.js";
import Location from "../models/Location.js";

import { validateEmployeeOrganization } from "../utils/organizationValidation.js";
import {
  CORRECTION_TYPE,
  OPEN_TRANSFER_STATUSES,
  RECORD_TYPES,
  TRANSFERABLE_STATUSES,
  TRANSFER_STATUSES,
  applyBlocker,
  assertChangeFitsType,
  assignmentsMatch,
  buildAssignmentSnapshot,
  buildOrganizationInput,
  createError,
  generateTransferNumber,
  getIndiaDateKey,
  normalizeId,
  sameId,
  validateCorrectionReason,
  validateReviewDecision,
  validateTransferRequest,
} from "./transferRules.js";

const withSession = (query, session) => (session ? query.session(session) : query);

const validateTransferAssignment = async (assignment, employeeId = null, session = null) => {
  const validation = await validateEmployeeOrganization(buildOrganizationInput(assignment), employeeId, session);
  if (validation.error) throw createError(validation.error, 400);
  return validation.values;
};

// Walks up from `reportingManager` and refuses a loop back to the employee.
const validateReportingHierarchy = async (employeeId, reportingManager, session = null) => {
  if (!employeeId || !reportingManager) return;

  const visited = new Set();
  let currentManagerId = normalizeId(reportingManager);

  while (currentManagerId) {
    if (currentManagerId === normalizeId(employeeId)) {
      throw createError("This reporting manager assignment would create a circular hierarchy.");
    }
    if (visited.has(currentManagerId)) {
      throw createError("The existing reporting hierarchy contains a circular reference.");
    }
    visited.add(currentManagerId);

    const manager = await withSession(Employee.findById(currentManagerId).select("manager").lean(), session);
    if (!manager) {
      throw createError("The reporting hierarchy contains an employee reference that no longer exists.", 409);
    }
    currentManagerId = normalizeId(manager.manager);
  }
};

// Every reference of the destination exists, is active and belongs to one
// company; the reporting manager is an active employee and no manager
// makes a loop.
const validateAssignmentReferences = async (assignment, employeeId = null, session = null) => {
  const normalized = await validateTransferAssignment(assignment, employeeId, session);

  let reportingManager = normalizeId(assignment.reportingManager);
  if (reportingManager) {
    if (!mongoose.isValidObjectId(reportingManager)) throw createError("Invalid reporting manager ID.");
    if (employeeId && sameId(reportingManager, employeeId)) {
      throw createError("An employee cannot be their own reporting manager.");
    }
    const managerEmployee = await withSession(Employee.findById(reportingManager).select("employmentStatus").lean(), session);
    if (!managerEmployee) throw createError("Reporting manager was not found.", 404);
    if (!TRANSFERABLE_STATUSES.includes(managerEmployee.employmentStatus)) {
      throw createError("Reporting manager must be an active or probation employee.");
    }
  } else {
    reportingManager = null;
  }

  const additionalManagers = [
    ...new Set([normalized.functionalManager, ...(normalized.projectManagers || []), normalized.siteManager].filter(Boolean).map(normalizeId)),
  ];
  for (const managerId of additionalManagers) {
    await validateReportingHierarchy(employeeId, managerId, session);
  }
  await validateReportingHierarchy(employeeId, reportingManager, session);

  return {
    company: normalized.company,
    businessUnit: normalized.businessUnitId,
    department: normalized.departmentId,
    subDepartment: normalized.subDepartmentId,
    designation: normalized.designationId,
    jobLevel: normalized.jobLevelId,
    location: normalized.locationId,
    reportingManager,
    functionalManager: normalized.functionalManager,
    projectManagers: normalized.projectManagers || [],
    siteManager: normalized.siteManager,
  };
};

const isDuplicateOn = (error, field, indexName) =>
  error?.code === 11000 && (error?.keyPattern?.[field] === 1 || error?.message?.includes(indexName));

const ACTIVE_TRANSFER_EXISTS = "This employee already has an active transfer request. Complete or cancel it before creating another.";

export const createTransferDraft = async ({
  employeeId,
  to,
  effectiveDate,
  reason,
  backdatedReason = "",
  transferType = "Multiple Changes",
  requestedBy,
  notes = "",
}) => {
  if (!mongoose.isValidObjectId(employeeId)) throw createError("Invalid employee ID.");
  if (!mongoose.isValidObjectId(requestedBy)) throw createError("Invalid requester ID.");

  const employee = await Employee.findById(employeeId)
    .select(
      "company businessUnitId departmentId subDepartmentId designationId jobLevelId locationId manager functionalManager projectManagers siteManager employmentStatus"
    )
    .lean();
  if (!employee) throw createError("Employee was not found.", 404);
  if (!TRANSFERABLE_STATUSES.includes(employee.employmentStatus)) {
    throw createError("Only active or probation employees can be transferred.");
  }

  const existingActiveTransfer = await EmployeeTransfer.findOne({ employee: employeeId, status: { $in: OPEN_TRANSFER_STATUSES } })
    .select("_id transferNumber status")
    .lean();
  if (existingActiveTransfer) {
    throw createError(
      `This employee already has an active transfer request (${existingActiveTransfer.status}). Complete or cancel it before creating another.`,
      409
    );
  }

  const input = validateTransferRequest({
    effectiveDate,
    reason,
    backdatedReason,
    transferType,
    notes,
    today: getIndiaDateKey(new Date()),
  });

  const validatedTo = await validateAssignmentReferences(to, employeeId);
  assertChangeFitsType({ transferType: input.transferType, from: buildAssignmentSnapshot(employee), to: validatedTo });

  const transferData = {
    employee: employeeId,
    transferType: input.transferType,
    from: buildAssignmentSnapshot(employee),
    to: validatedTo,
    effectiveDate: input.effectiveDate,
    reason: input.reason,
    backdatedReason: input.backdatedReason,
    requestedBy,
    notes: input.notes,
    status: "Draft",
    auditHistory: [{ action: "Created", performedBy: requestedBy, performedAt: new Date(), remarks: "Transfer draft created." }],
  };

  // Retry only a clash on the generated transfer number.
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await EmployeeTransfer.create({ ...transferData, transferNumber: generateTransferNumber() });
    } catch (error) {
      if (isDuplicateOn(error, "employee", "unique_active_employee_transfer")) throw createError(ACTIVE_TRANSFER_EXISTS, 409);
      if (!isDuplicateOn(error, "transferNumber", "unique_employee_transfer_number")) throw error;
    }
  }
  throw createError("Unable to generate a unique employee transfer number. Please try again.", 503);
};

export const submitTransferForApproval = async ({ transferId, submittedBy }) => {
  if (!mongoose.isValidObjectId(transferId)) throw createError("Invalid transfer ID.");
  if (!mongoose.isValidObjectId(submittedBy)) throw createError("Invalid submitter ID.");

  const transfer = await EmployeeTransfer.findById(transferId);
  if (!transfer) throw createError("Transfer request was not found.", 404);
  if (transfer.status !== "Draft") throw createError("Only draft transfer requests can be submitted for approval.");
  if (!sameId(transfer.requestedBy, submittedBy)) {
    throw createError("Only the user who created this transfer draft can submit it.", 403);
  }

  const updatedTransfer = await EmployeeTransfer.findOneAndUpdate(
    { _id: transferId, status: "Draft", requestedBy: submittedBy },
    {
      $set: { status: "Pending" },
      $push: {
        auditHistory: { action: "Submitted", performedBy: submittedBy, performedAt: new Date(), remarks: "Transfer submitted for approval." },
      },
    },
    { returnDocument: "after", runValidators: true }
  );
  if (!updatedTransfer) {
    throw createError("The transfer draft was changed or submitted by another request. Please refresh and try again.", 409);
  }
  return updatedTransfer;
};

// Approve or reject a pending transfer; never one's own.
export const reviewTransferRequest = async ({ transferId, reviewedBy, decision, rejectionReason = "" }) => {
  if (!mongoose.isValidObjectId(transferId)) throw createError("Invalid transfer ID.");
  if (!mongoose.isValidObjectId(reviewedBy)) throw createError("Invalid reviewer ID.");
  const reasonText = validateReviewDecision(decision, rejectionReason);

  const transfer = await EmployeeTransfer.findOneAndUpdate(
    { _id: transferId, status: "Pending", requestedBy: { $ne: reviewedBy } },
    {
      $set: { status: decision, reviewedBy, reviewedAt: new Date(), rejectionReason: reasonText },
      $push: {
        auditHistory: {
          action: decision,
          performedBy: reviewedBy,
          performedAt: new Date(),
          remarks: decision === "Rejected" ? reasonText : "Transfer approved.",
        },
      },
    },
    { returnDocument: "after", runValidators: true }
  );

  if (!transfer) {
    const existingTransfer = await EmployeeTransfer.findById(transferId).select("status requestedBy");
    if (!existingTransfer) throw createError("Transfer request was not found.", 404);
    if (sameId(existingTransfer.requestedBy, reviewedBy)) {
      throw createError("You cannot approve or reject your own transfer request.", 403);
    }
    throw createError("Only pending transfer requests can be reviewed.", 409);
  }
  return transfer;
};

export const cancelTransferRequest = async ({ transferId, cancelledBy }) => {
  if (!mongoose.isValidObjectId(transferId)) throw createError("Invalid transfer ID.");
  if (!mongoose.isValidObjectId(cancelledBy)) throw createError("Invalid user ID.");

  const transfer = await EmployeeTransfer.findOneAndUpdate(
    { _id: transferId, requestedBy: cancelledBy, status: { $in: ["Draft", "Pending"] } },
    {
      $set: { status: "Cancelled", cancelledBy, cancelledAt: new Date() },
      $push: {
        auditHistory: { action: "Cancelled", performedBy: cancelledBy, performedAt: new Date(), remarks: "Transfer request cancelled by requester." },
      },
    },
    { returnDocument: "after", runValidators: true }
  );

  if (!transfer) {
    const existingTransfer = await EmployeeTransfer.findById(transferId).select("requestedBy status");
    if (!existingTransfer) throw createError("Transfer request was not found.", 404);
    if (!sameId(existingTransfer.requestedBy, cancelledBy)) {
      throw createError("Only the original requester can cancel this transfer.", 403);
    }
    throw createError("Only Draft or Pending transfer requests can be cancelled.", 409);
  }
  return transfer;
};

// Names of the destination's department, designation and location, for
// the employee's legacy text fields. Throws 409 when one has gone.
const destinationNames = async (validated, session) => {
  const lookup = async (Model, id, label) => {
    if (!id) return null;
    const record = await Model.findById(id).select("name").session(session);
    if (!record) throw createError(`Destination ${label} was not found.`, 409);
    return record;
  };
  const [department, designation, location] = await Promise.all([
    lookup(Department, validated.department, "department"),
    lookup(Designation, validated.designation, "designation"),
    lookup(Location, validated.location, "location"),
  ]);
  return { department, designation, location };
};

// Writes a validated assignment onto an Employee document and saves it,
// keeping the legacy text fields (department, designation, workLocation)
// in step.
const writeAssignment = async (employee, validated, session) => {
  const names = await destinationNames(validated, session);
  const legacyDepartment = names.department?.name || employee.department;
  if (typeof legacyDepartment !== "string" || !legacyDepartment.trim()) {
    throw createError("A department name is required for this employee.");
  }

  employee.department = legacyDepartment;
  employee.designation = names.designation?.name || "";
  employee.workLocation = names.location?.name || "";

  employee.company = validated.company;
  employee.businessUnitId = validated.businessUnit;
  employee.departmentId = validated.department;
  employee.subDepartmentId = validated.subDepartment;
  employee.designationId = validated.designation;
  employee.jobLevelId = validated.jobLevel;
  employee.locationId = validated.location;
  employee.manager = validated.reportingManager;
  employee.functionalManager = validated.functionalManager;
  employee.projectManagers = validated.projectManagers || [];
  employee.siteManager = validated.siteManager;
  await employee.save({ session });
};

// POST /employees/:id/corrections { to, reason }: HR corrects a mistake in
// an employee's organization assignment. Applied at once, no approval;
// recorded as a "Correction" (not a transfer) with what it was and why.
// Not one's own record, and not while a transfer for the employee is open
// (it would then no longer match its starting point).
export const correctEmployeeAssignment = async ({ employeeId, to, reason, correctedBy }) => {
  if (!mongoose.isValidObjectId(employeeId)) throw createError("Invalid employee ID.");
  if (!mongoose.isValidObjectId(correctedBy)) throw createError("Invalid user ID.");
  if (!to || typeof to !== "object" || Array.isArray(to)) throw createError("The corrected assignment is required.");
  const reasonText = validateCorrectionReason(reason);

  const session = await mongoose.startSession();
  let correction = null;
  try {
    await session.withTransaction(async () => {
      const employee = await Employee.findById(employeeId).session(session);
      if (!employee) throw createError("Employee was not found.", 404);
      if (sameId(employee.user, correctedBy)) throw createError("You can't correct your own record.", 403);

      const open = await EmployeeTransfer.findOne({ employee: employeeId, status: { $in: OPEN_TRANSFER_STATUSES } })
        .select("transferNumber status")
        .session(session)
        .lean();
      if (open) {
        throw createError(
          `This employee has an open transfer (${open.transferNumber || open.status}). Finish or cancel it before correcting the record.`,
          409
        );
      }

      // Fields left out of `to` keep their current value.
      const from = buildAssignmentSnapshot(employee);
      const target = { ...from, ...Object.fromEntries(Object.entries(to).filter(([key]) => key in from)) };
      const validated = await validateAssignmentReferences(target, employee._id, session);
      const changed = assertChangeFitsType({ transferType: CORRECTION_TYPE, from, to: validated });

      await writeAssignment(employee, validated, session);

      const now = new Date();
      [correction] = await EmployeeTransfer.create(
        [
          {
            employee: employee._id,
            transferNumber: generateTransferNumber(now),
            transferType: CORRECTION_TYPE,
            from,
            to: validated,
            effectiveDate: now,
            reason: reasonText,
            status: "Applied",
            requestedBy: correctedBy,
            appliedBy: correctedBy,
            appliedAt: now,
            notes: `Corrected: ${changed.join(", ")}.`,
            auditHistory: [{ action: "Corrected", performedBy: correctedBy, performedAt: now, remarks: reasonText }],
          },
        ],
        { session }
      );
    });
    return correction;
  } finally {
    await session.endSession();
  }
};

// Apply an approved transfer on or after its effective date, if the
// employee's assignment hasn't changed since it was drafted. In a
// transaction.
export const applyApprovedTransfer = async ({ transferId, appliedBy }) => {
  if (!mongoose.isValidObjectId(transferId)) throw createError("Invalid transfer ID.");
  if (!mongoose.isValidObjectId(appliedBy)) throw createError("Invalid user ID for transfer application.");

  const session = await mongoose.startSession();
  let appliedTransfer = null;
  try {
    await session.withTransaction(async () => {
      const transfer = await EmployeeTransfer.findById(transferId).session(session);
      if (!transfer) throw createError("Transfer request was not found.", 404);
      if (transfer.status !== "Approved") throw createError("Only approved transfer requests can be applied.", 409);

      const employee = await Employee.findById(transfer.employee).session(session);
      if (!employee) throw createError("Employee was not found.", 404);

      const blocker = applyBlocker({
        status: transfer.status,
        effectiveDateKey: getIndiaDateKey(new Date(transfer.effectiveDate)),
        today: getIndiaDateKey(new Date()),
        employeeStatus: employee.employmentStatus,
        assignmentUnchanged: assignmentsMatch(buildAssignmentSnapshot(employee), transfer.from),
      });
      if (blocker) throw blocker;

      const validated = await validateAssignmentReferences(transfer.to, employee._id, session);
      await writeAssignment(employee, validated, session);

      transfer.status = "Applied";
      transfer.appliedAt = new Date();
      transfer.appliedBy = appliedBy;
      transfer.auditHistory.push({
        action: "Applied",
        performedBy: appliedBy,
        performedAt: new Date(),
        remarks: "Approved transfer applied to employee record.",
      });
      await transfer.save({ session });

      appliedTransfer = transfer;
    });
    return appliedTransfer;
  } finally {
    await session.endSession();
  }
};

export const listEmployeeTransfers = async ({
  employeeId,
  status,
  transferType,
  page = 1,
  limit = 20,
}) => {
  const filter = {};

  if (employeeId) {
    if (!mongoose.isValidObjectId(employeeId)) {
      throw createError("Invalid employee ID.");
    }

    filter.employee = employeeId;
  }

  if (status) {
    if (!TRANSFER_STATUSES.includes(status)) {
      throw createError("Invalid transfer status.");
    }

    filter.status = status;
  }

  // Corrections are listed only when asked for by type.
  if (transferType) {
    if (!RECORD_TYPES.includes(transferType)) {
      throw createError("Invalid transfer type.");
    }

    filter.transferType = transferType;
  } else {
    filter.transferType = { $ne: CORRECTION_TYPE };
  }

  const currentPage = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (currentPage - 1) * pageSize;

  const [transfers, total] = await Promise.all([
    EmployeeTransfer.find(filter)
      .populate({
  path: "employee",
  select: "employeeId department designation employmentStatus user personal.firstName personal.lastName",
  populate: {
    path: "user",
    select: "name email",
  },
})
      .populate("requestedBy", "name email")
      .populate("reviewedBy", "name email")
    .populate("appliedBy", "name email")
    .populate("cancelledBy", "name email")
    .populate("auditHistory.performedBy", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),

    EmployeeTransfer.countDocuments(filter),
  ]);

  return {
    transfers,
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};


export const getEmployeeTransferById = async (transferId) => {
  if (!mongoose.isValidObjectId(transferId)) {
    throw createError("Invalid transfer ID.");
  }

  const transfer = await EmployeeTransfer.findById(transferId)
.populate({
  path: "employee",
  select: "employeeId department designation employmentStatus user personal.firstName personal.lastName",
  populate: {
    path: "user",
    select: "name email",
  },
})
    .populate("requestedBy", "name email")
    .populate("reviewedBy", "name email")
    .populate("appliedBy", "name email")
    .populate("cancelledBy", "name email")
    .populate("auditHistory.performedBy", "name email")
    .populate("from.company", "name code")
    .populate("from.businessUnit", "name code")
    .populate("from.department", "name code")
    .populate("from.subDepartment", "name code")
    .populate("from.designation", "name code")
    .populate("from.jobLevel", "name code rank")
    .populate("from.location", "name code type")
    .populate(
      "from.reportingManager",
      "name email employeeId"
    )
    .populate(
      "from.functionalManager",
      "name email employeeId"
    )
    .populate(
      "from.projectManagers",
      "name email employeeId"
    )
    .populate(
      "from.siteManager",
      "name email employeeId"
    )
    .populate("to.company", "name code")
    .populate("to.businessUnit", "name code")
    .populate("to.department", "name code")
    .populate("to.subDepartment", "name code")
    .populate("to.designation", "name code")
    .populate("to.jobLevel", "name code rank")
    .populate("to.location", "name code type")
    .populate(
      "to.reportingManager",
      "name email employeeId"
    )
    .populate(
      "to.functionalManager",
      "name email employeeId"
    )
    .populate(
      "to.projectManagers",
      "name email employeeId"
    )
    .populate(
      "to.siteManager",
      "name email employeeId"
    );

  if (!transfer) {
    throw createError("Employee transfer request was not found.", 404);
  }

  return transfer;
};
