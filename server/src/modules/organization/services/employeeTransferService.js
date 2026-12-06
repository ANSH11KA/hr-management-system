
import mongoose from "mongoose";
import { randomBytes } from "crypto";

import EmployeeTransfer from "../models/EmployeeTransfer.js";
import Employee from "../../employees/models/Employee.js";

import Company from "../models/Company.js";
import BusinessUnit from "../models/BusinessUnit.js";
import Department from "../models/Department.js";
import Designation from "../models/Designation.js";
import JobLevel from "../models/JobLevel.js";
import Location from "../models/Location.js";

import {
  validateEmployeeOrganization,
} from "../utils/organizationValidation.js";

// Transfer statuses
const TRANSFER_STATUSES = [
  "Draft",
  "Pending",
  "Approved",
  "Rejected",
  "Cancelled",
  "Applied",
];

// Employee fields represented by a transfer assignment.
const ASSIGNMENT_FIELDS = [
  "company",
  "businessUnit",
  "department",
  "subDepartment",
  "designation",
  "jobLevel",
  "location",
  "reportingManager",
  "functionalManager",
  "projectManagers",
  "siteManager",
];

// Create a consistent application error.
const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Get a calendar date in the Indian timezone (YYYY-MM-DD).
const getIndiaDateKey = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value])
  );

  return `${values.year}-${values.month}-${values.day}`;
};

// Validate and parse the transfer effective date.
const parseTransferEffectiveDate = (value) => {
  if (!value) {
    throw createError("A valid transfer effective date is required.");
  }

  // Handle date-picker values without timezone shifting.
  if (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    const [year, month, day] = value.split("-").map(Number);

    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw createError("A valid transfer effective date is required.");
    }

    return {
      date,
      dateKey: value,
    };
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw createError("A valid transfer effective date is required.");
  }

  return {
    date,
    dateKey: getIndiaDateKey(date),
  };
};

// Convert optional MongoDB references to string or null.
const normalizeId = (value) => {
  if (!value) return null;

  return String(value._id || value);
};

// Compare two optional references.
const sameId = (first, second) => {
  return normalizeId(first) === normalizeId(second);
};

// Generate a unique transfer reference.
// Generate a transfer reference using the India calendar date.
const generateTransferNumber = () => {
  const date = getIndiaDateKey(new Date()).replace(/-/g, "");

  const suffix = randomBytes(4)
    .toString("hex")
    .toUpperCase();

  return `TRF-${date}-${suffix}`;
};

// Convert an Employee's current assignment into a transfer snapshot.
const buildAssignmentSnapshot = (employee) => ({
  company: employee.company || null,
  businessUnit: employee.businessUnitId || null,
  department: employee.departmentId || null,
  subDepartment: employee.subDepartmentId || null,
  designation: employee.designationId || null,
  jobLevel: employee.jobLevelId || null,
  location: employee.locationId || null,
  reportingManager: employee.manager || null,
  functionalManager: employee.functionalManager || null,
  projectManagers: employee.projectManagers || [],
  siteManager: employee.siteManager || null,
});

// Check whether the employee's current assignment
// still matches the transfer's original snapshot.
const assignmentsMatch = (current, snapshot) => {
  return ASSIGNMENT_FIELDS.every((field) => {
    if (field === "projectManagers") {
      const currentIds = (current[field] || [])
        .map(normalizeId)
        .filter(Boolean)
        .sort();

      const snapshotIds = (snapshot[field] || [])
        .map(normalizeId)
        .filter(Boolean)
        .sort();

      return (
        currentIds.length === snapshotIds.length &&
        currentIds.every(
          (id, index) => id === snapshotIds[index]
        )
      );
    }

    return sameId(current[field], snapshot[field]);
  });
};

// Convert a transfer destination into organization validation input.
const buildOrganizationInput = (assignment) => ({
  company: assignment.company,
  businessUnitId: assignment.businessUnit,
  departmentId: assignment.department,
  subDepartmentId: assignment.subDepartment,
  designationId: assignment.designation,
  jobLevelId: assignment.jobLevel,
  locationId: assignment.location,
  manager: assignment.reportingManager,
  functionalManager: assignment.functionalManager,
  projectManagers: assignment.projectManagers || [],
  siteManager: assignment.siteManager,
});


const validateTransferAssignment = async (
  assignment,
  employeeId = null,
  session = null
) => {
  const validation = await validateEmployeeOrganization(
    buildOrganizationInput(assignment),
    employeeId,
    session
  );

  if (validation.error) {
    throw createError(validation.error, 400);
  }

  return validation.values;
};

// Ensure all assignment references belong to the same company
// and that the selected records are active.

const validateReportingHierarchy = async (
  employeeId,
  reportingManager,
  session = null
) => {
  if (!employeeId || !reportingManager) return;

  const visited = new Set();
  let currentManagerId = normalizeId(reportingManager);

  while (currentManagerId) {
    if (currentManagerId === normalizeId(employeeId)) {
      throw createError(
        "This reporting manager assignment would create a circular hierarchy."
      );
    }

    if (visited.has(currentManagerId)) {
      throw createError(
        "The existing reporting hierarchy contains a circular reference."
      );
    }

    visited.add(currentManagerId);

    let query = Employee.findById(currentManagerId)
      .select("manager")
      .lean();

    if (session) {
      query = query.session(session);
    }

    const manager = await query;

        if (!manager) {
      throw createError(
        "The reporting hierarchy contains an employee reference that no longer exists.",
        409
      );
    }

    currentManagerId = normalizeId(manager.manager);
  }
};

const validateAssignmentReferences = async (
  assignment,
  employeeId = null,
  session = null
) => {
const normalized = await validateTransferAssignment(
  assignment,
  employeeId,
  session
);

  let reportingManager = normalizeId(assignment.reportingManager);

  if (reportingManager) {
    if (!mongoose.isValidObjectId(reportingManager)) {
      throw createError("Invalid reporting manager ID.");
    }

    if (employeeId && sameId(reportingManager, employeeId)) {
      throw createError(
        "An employee cannot be their own reporting manager."
      );
    }

let managerQuery = Employee.findById(reportingManager)
  .select("employmentStatus")
  .lean();

if (session) {
  managerQuery = managerQuery.session(session);
}

const managerEmployee = await managerQuery;

    if (!managerEmployee) {
      throw createError("Reporting manager was not found.", 404);
    }

    if (
      !["active", "probation"].includes(
        managerEmployee.employmentStatus
      )
    ) {
      throw createError(
        "Reporting manager must be an active or probation employee."
      );
    }
  } else {
    reportingManager = null;
  }
  const additionalManagers = [
    normalized.functionalManager,
    ...(normalized.projectManagers || []),
    normalized.siteManager,
  ].filter(Boolean);

  const uniqueAdditionalManagers = [
    ...new Set(additionalManagers.map(normalizeId)),
  ];

  for (const managerId of uniqueAdditionalManagers) {
await validateReportingHierarchy(
  employeeId,
  managerId,
  session
);
  }

await validateReportingHierarchy(
  employeeId,
  reportingManager,
  session
);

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
  if (!mongoose.isValidObjectId(employeeId)) {
    throw createError("Invalid employee ID.");
  }

  if (!mongoose.isValidObjectId(requestedBy)) {
    throw createError("Invalid requester ID.");
  }

  const employee = await Employee.findById(employeeId)
    .select(
      "company businessUnitId departmentId subDepartmentId designationId jobLevelId locationId manager functionalManager projectManagers siteManager employmentStatus"
    )
    .lean();

  if (!employee) {
    throw createError("Employee was not found.", 404);
  }

  if (!["active", "probation"].includes(employee.employmentStatus)) {
    throw createError(
      "Only active or probation employees can be transferred."
    );
  }
  const existingActiveTransfer = await EmployeeTransfer.findOne({
  employee: employeeId,
  status: { $in: ["Draft", "Pending", "Approved"] },
})
  .select("_id transferNumber status")
  .lean();

if (existingActiveTransfer) {
  throw createError(
    `This employee already has an active transfer request (${existingActiveTransfer.status}). Complete or cancel it before creating another.`,
    409
  );
}

  const parsed = parseTransferEffectiveDate(effectiveDate);
  const todayIndiaDateKey = getIndiaDateKey(new Date());
  const isBackdated = parsed.dateKey < todayIndiaDateKey;

  if (
    isBackdated &&
    (
      typeof backdatedReason !== "string" ||
      backdatedReason.trim().length < 5
    )
  ) {
    throw createError(
      "A backdated transfer requires an explanation of at least 5 characters."
    );
  }

  if (
    typeof backdatedReason === "string" &&
    backdatedReason.trim().length > 2000
  ) {
    throw createError(
      "Backdated reason cannot exceed 2000 characters."
    );
  }

  if (typeof reason !== "string" || reason.trim().length < 5) {
    throw createError(
      "Transfer reason must contain at least 5 characters."
    );
  }

  const allowedTransferTypes = [
    "Business Unit Transfer",
    "Department Transfer",
    "Designation Change",
    "Location Transfer",
    "Manager Change",
    "Multiple Changes",
  ];

  if (!allowedTransferTypes.includes(transferType)) {
    throw createError("Invalid transfer type.");
  }

  const validatedTo = await validateAssignmentReferences(
    to,
    employeeId
  );

  const transferData = {
    employee: employeeId,
    transferType,
    from: buildAssignmentSnapshot(employee),
    to: validatedTo,
    effectiveDate: parsed.date,
    reason: reason.trim(),
    backdatedReason:
      typeof backdatedReason === "string"
        ? backdatedReason.trim()
        : "",
    requestedBy,
    notes: typeof notes === "string" ? notes.trim() : "",
    status: "Draft",
    auditHistory: [
      {
        action: "Created",
        performedBy: requestedBy,
        performedAt: new Date(),
        remarks: "Transfer draft created.",
      },
    ],
  };

  let transfer = null;
  const maxAttempts = 5;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      transfer = await EmployeeTransfer.create({
        ...transferData,
        transferNumber: generateTransferNumber(),
      });

      break;
} catch (error) {
  const isActiveTransferCollision =
    error?.code === 11000 &&
    (
      error?.keyPattern?.employee === 1 ||
      error?.message?.includes("unique_active_employee_transfer")
    );

  if (isActiveTransferCollision) {
    throw createError(
      "This employee already has an active transfer request. Complete or cancel it before creating another.",
      409
    );
  }

  const isTransferNumberCollision =
    error?.code === 11000 &&
    (
      error?.keyPattern?.transferNumber === 1 ||
      error?.message?.includes("unique_employee_transfer_number")
    );

  if (!isTransferNumberCollision || attempt === maxAttempts) {
    throw error;
  }
}
  }

  if (!transfer) {
    throw createError(
      "Unable to generate a unique employee transfer number. Please try again.",
      503
    );
  }

  return transfer;
};


export const submitTransferForApproval = async ({
  transferId,
  submittedBy,
}) => {
  if (!mongoose.isValidObjectId(transferId)) {
    throw createError("Invalid transfer ID.");
  }

  if (!mongoose.isValidObjectId(submittedBy)) {
    throw createError("Invalid submitter ID.");
  }

  const transfer = await EmployeeTransfer.findById(transferId);

  if (!transfer) {
    throw createError("Transfer request was not found.", 404);
  }

  if (transfer.status !== "Draft") {
    throw createError(
      "Only draft transfer requests can be submitted for approval."
    );
  }

  if (!sameId(transfer.requestedBy, submittedBy)) {
    throw createError(
      "Only the user who created this transfer draft can submit it.",
      403
    );
  }

  const updatedTransfer = await EmployeeTransfer.findOneAndUpdate(
    {
      _id: transferId,
      status: "Draft",
      requestedBy: submittedBy,
    },
    {
      $set: {
        status: "Pending",
      },
      $push: {
        auditHistory: {
          action: "Submitted",
          performedBy: submittedBy,
          performedAt: new Date(),
          remarks: "Transfer submitted for approval.",
        },
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    }
  );

  if (!updatedTransfer) {
    throw createError(
      "The transfer draft was changed or submitted by another request. Please refresh and try again.",
      409
    );
  }

  return updatedTransfer;
};

export const reviewTransferRequest = async ({
  transferId,
  reviewedBy,
  decision,
  rejectionReason = "",
}) => {
  if (!mongoose.isValidObjectId(transferId)) {
    throw createError("Invalid transfer ID.");
  }

  if (!mongoose.isValidObjectId(reviewedBy)) {
    throw createError("Invalid reviewer ID.");
  }

  if (!["Approved", "Rejected"].includes(decision)) {
    throw createError(
      "Review decision must be Approved or Rejected."
    );
  }

  if (
    decision === "Rejected" &&
    (
      typeof rejectionReason !== "string" ||
      rejectionReason.trim().length < 5
    )
  ) {
    throw createError(
      "A rejection reason of at least 5 characters is required."
    );
  }

  const update = {
    status: decision,
    reviewedBy,
    reviewedAt: new Date(),
    rejectionReason:
      decision === "Rejected" ? rejectionReason.trim() : "",
  };

  const transfer = await EmployeeTransfer.findOneAndUpdate(
{
  _id: transferId,
  status: "Pending",
  requestedBy: { $ne: reviewedBy },
},
    {
      $set: update,
      $push: {
        auditHistory: {
          action: decision,
          performedBy: reviewedBy,
          performedAt: new Date(),
          remarks:
            decision === "Rejected"
              ? rejectionReason.trim()
              : "Transfer approved.",
        },
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    }
  );

  if (!transfer) {
const existingTransfer = await EmployeeTransfer.findById(
  transferId
).select("status requestedBy");

    // Check existence first: a missing transfer must return 404, not a TypeError.
    if (!existingTransfer) {
      throw createError("Transfer request was not found.", 404);
    }

if (sameId(existingTransfer.requestedBy, reviewedBy)) {
  throw createError(
    "You cannot approve or reject your own transfer request.",
    403
  );
}

    throw createError(
      "Only pending transfer requests can be reviewed.",
      409
    );
  }

  return transfer;
};
export const cancelTransferRequest = async ({
  transferId,
  cancelledBy,
}) => {
  if (!mongoose.isValidObjectId(transferId)) {
    throw createError("Invalid transfer ID.");
  }

  if (!mongoose.isValidObjectId(cancelledBy)) {
    throw createError("Invalid user ID.");
  }

  const transfer = await EmployeeTransfer.findOneAndUpdate(
    {
      _id: transferId,
      requestedBy: cancelledBy,
      status: { $in: ["Draft", "Pending"] },
    },
    {
      $set: {
        status: "Cancelled",
        cancelledBy,
        cancelledAt: new Date(),
      },
      $push: {
        auditHistory: {
          action: "Cancelled",
          performedBy: cancelledBy,
          performedAt: new Date(),
          remarks: "Transfer request cancelled by requester.",
        },
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    }
  );

  if (!transfer) {
    const existingTransfer = await EmployeeTransfer.findById(
      transferId
    ).select("requestedBy status");

    if (!existingTransfer) {
      throw createError("Transfer request was not found.", 404);
    }

    if (!sameId(existingTransfer.requestedBy, cancelledBy)) {
      throw createError(
        "Only the original requester can cancel this transfer.",
        403
      );
    }

    throw createError(
      "Only Draft or Pending transfer requests can be cancelled.",
      409
    );
  }

  return transfer;
};


export const applyApprovedTransfer = async ({
  transferId,
  appliedBy,
}) => {
  if (!mongoose.isValidObjectId(transferId)) {
    throw createError("Invalid transfer ID.");
  }

  if (!mongoose.isValidObjectId(appliedBy)) {
    throw createError("Invalid user ID for transfer application.");
  }
  const session = await mongoose.startSession();
  let appliedTransfer = null;

  try {
    await session.withTransaction(async () => {
      const transfer = await EmployeeTransfer.findById(
        transferId
      ).session(session);

      if (!transfer) {
        throw createError("Transfer request was not found.", 404);
      }

      if (transfer.status !== "Approved") {
        throw createError(
          "Only approved transfer requests can be applied.",
          409
        );
      }

      const todayIndiaDateKey = getIndiaDateKey(new Date());
      const effectiveIndiaDateKey = getIndiaDateKey(
        new Date(transfer.effectiveDate)
      );

      if (effectiveIndiaDateKey > todayIndiaDateKey) {
        throw createError(
          "This transfer cannot be applied before its effective date."
        );
      }

      const employee = await Employee.findById(
        transfer.employee
      ).session(session);

      if (!employee) {
        throw createError("Employee was not found.", 404);
      }

      if (!["active", "probation"].includes(employee.employmentStatus)) {
        throw createError(
          "Only active or probation employees can receive a transfer."
        );
      }

      const currentAssignment = buildAssignmentSnapshot(employee);

      if (!assignmentsMatch(currentAssignment, transfer.from)) {
        throw createError(
          "The employee's current organization assignment has changed since this transfer was created. Please create a new transfer request.",
          409
        );
      }

      const validated = await validateAssignmentReferences(
        transfer.to,
        employee._id,
        session
      );

      let departmentRecord = null;
      let designationRecord = null;
      let locationRecord = null;

      if (validated.department) {
        departmentRecord = await Department.findById(
          validated.department
        )
          .select("name")
          .session(session);

        if (!departmentRecord) {
          throw createError(
            "Destination department was not found.",
            409
          );
        }
      }

      if (validated.designation) {
        designationRecord = await Designation.findById(
          validated.designation
        )
          .select("name")
          .session(session);

        if (!designationRecord) {
          throw createError(
            "Destination designation was not found.",
            409
          );
        }
      }

      if (validated.location) {
        locationRecord = await Location.findById(
          validated.location
        )
          .select("name")
          .session(session);

        if (!locationRecord) {
          throw createError(
            "Destination location was not found.",
            409
          );
        }
      }

      const legacyDepartment =
        departmentRecord?.name || employee.department;

      if (
        typeof legacyDepartment !== "string" ||
        !legacyDepartment.trim()
      ) {
        throw createError(
          "A department name is required for this employee."
        );
      }

      // Synchronize legacy employee fields.
      employee.department = legacyDepartment;
      employee.designation = designationRecord?.name || "";
      employee.workLocation = locationRecord?.name || "";

      // Update structured organization assignments.
      employee.company = validated.company;
      employee.businessUnitId = validated.businessUnit;
      employee.departmentId = validated.department;
      employee.subDepartmentId = validated.subDepartment;
      employee.designationId = validated.designation;
      employee.jobLevelId = validated.jobLevel;
      employee.locationId = validated.location;

      // Update reporting hierarchy.
      employee.manager = validated.reportingManager;
      employee.functionalManager = validated.functionalManager;
      employee.projectManagers = validated.projectManagers || [];
      employee.siteManager = validated.siteManager;

      await employee.save({ session });

      transfer.status = "Applied";
      transfer.appliedAt = new Date();
      transfer.appliedBy = appliedBy;

      await transfer.save({ session });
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

  const allowedTransferTypes = [
    "Business Unit Transfer",
    "Department Transfer",
    "Designation Change",
    "Location Transfer",
    "Manager Change",
    "Multiple Changes",
  ];

  if (transferType) {
    if (!allowedTransferTypes.includes(transferType)) {
      throw createError("Invalid transfer type.");
    }

    filter.transferType = transferType;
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
