
import mongoose from "mongoose";

import TeamHelpRequest from "../../../modules/tasks/models/TeamHelpRequest.js";
import TaskAssignment from "../../../modules/tasks/models/TaskAssignment.js";
import Employee from "../../../modules/employees/models/Employee.js";
import { wrap } from "../../../shared/utils/wrap.js";

const isStr = (value) => typeof value === "string";

const ELIGIBLE_STATUSES = ["active", "probation"];

const OPEN_STATUSES = [
  "Pending Helper",
  "Pending Manager",
];

const isValidId = (value) =>
  mongoose.Types.ObjectId.isValid(value);

// =====================================
// GET HELP REQUESTS
// Admin: All requests
// Manager: Requests assigned to that manager
// Employee: Requests made by or for that employee
// =====================================

export const listHelpRequests = wrap(async (req, res) => {
  const filter = {};

  if (req.user.role === "employee") {
    if (!req.employee) {
      return res.status(403).json({
        message: "Employee profile not found",
      });
    }

    filter.$or = [
      { requestedBy: req.employee._id },
      { helper: req.employee._id },
    ];
  } else if (req.user.role === "manager") {
    filter.manager = req.user._id;
  } else if (req.user.role !== "hr") {
    return res.status(403).json({
      message: "You are not authorized to view help requests",
    });
  }

  if (req.query.status) {
const allowedStatuses = [
  ...OPEN_STATUSES,
  "Approved",
  "Declined by Helper",
  "Rejected by Manager",
  "Cancelled",
  "Revoked",
];

    if (!allowedStatuses.includes(req.query.status)) {
      return res.status(400).json({
        message: "Invalid help request status",
      });
    }

    filter.status = req.query.status;
  }

  const requests = await TeamHelpRequest.find(filter)
    .populate({
      path: "task",
      select: "title status progress dueDate assignedTo isActive",
      populate: {
        path: "assignedTo",
        select: "employeeId personal department designation",
      },
    })
    .populate({
      path: "requestedBy",
      select: "employeeId personal department designation user",
      populate: {
        path: "user",
        select: "name email",
      },
    })
    .populate({
      path: "helper",
      select: "employeeId personal department designation user",
      populate: {
        path: "user",
        select: "name email",
      },
    })
.populate("manager", "name email")
.populate("managerResponse.respondedBy", "name email")
.populate("revocation.revokedBy", "name email")
.sort({ createdAt: -1 });
  return res.status(200).json({
    count: requests.length,
    requests,
  });
});

// =====================================
// GET ELIGIBLE TEAM MEMBERS
// Employee can request help from another
// active/probation employee with the same manager
// =====================================

export const listTeamMembers = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found",
    });
  }

  if (!req.employee.manager) {
    return res.status(400).json({
      message: "You do not have a reporting manager assigned",
    });
  }

  const employees = await Employee.find({
    manager: req.employee.manager,
    _id: { $ne: req.employee._id },
    employmentStatus: { $in: ELIGIBLE_STATUSES },
  })
    .select(
      "employeeId personal department designation employmentStatus user"
    )
    .populate("user", "name email")
    .sort({ employeeId: 1 });

  return res.status(200).json({
    count: employees.length,
    employees,
  });
});

// =====================================
// CREATE HELP REQUEST
// Only the original task owner can request help
// =====================================

export const createHelpRequest = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found",
    });
  }

  const {
    taskId,
    helperId,
    reason,
  } = req.body || {};

  if (!isValidId(taskId)) {
    return res.status(400).json({
      message: "A valid task assignment ID is required",
    });
  }

  if (!isValidId(helperId)) {
    return res.status(400).json({
      message: "A valid helper employee ID is required",
    });
  }

  if (
    !isStr(reason) ||
    reason.trim().length < 10 ||
    reason.trim().length > 500
  ) {
    return res.status(400).json({
      message: "Reason must contain between 10 and 500 characters",
    });
  }

  if (!ELIGIBLE_STATUSES.includes(req.employee.employmentStatus)) {
    return res.status(403).json({
      message: "Only active or probation employees can request help",
    });
  }

  if (!req.employee.manager) {
    return res.status(400).json({
      message: "You do not have a reporting manager assigned",
    });
  }

  const assignment = await TaskAssignment.findOne({
    _id: taskId,
    assignedTo: req.employee._id,
    isActive: true,
  });

  if (!assignment) {
    return res.status(404).json({
      message: "Active task assigned to you was not found",
    });
  }

  if (assignment.status === "Completed") {
    return res.status(400).json({
      message: "You cannot request help for a completed task",
    });
  }

  const helper = await Employee.findOne({
    _id: helperId,
    manager: req.employee.manager,
    employmentStatus: { $in: ELIGIBLE_STATUSES },
  });

  if (!helper) {
    return res.status(400).json({
      message:
        "The selected helper must be an active or probation employee in your team",
    });
  }

  if (String(helper._id) === String(req.employee._id)) {
    return res.status(400).json({
      message: "You cannot request help from yourself",
    });
  }

  const managerEmployee = await Employee.findOne({
    _id: req.employee.manager,
    employmentStatus: { $in: ELIGIBLE_STATUSES },
  }).select("_id user");

  if (!managerEmployee?.user) {
    return res.status(400).json({
      message: "Your reporting manager's user account was not found",
    });
  }

  const alreadyApproved = assignment.helpers.some(
    (item) => String(item.employee) === String(helper._id)
  );

  if (alreadyApproved) {
    return res.status(409).json({
      message: "This employee is already an approved helper for the task",
    });
  }

  const existingRequest = await TeamHelpRequest.findOne({
    task: assignment._id,
    requestedBy: req.employee._id,
    helper: helper._id,
    status: { $in: OPEN_STATUSES },
  });

  if (existingRequest) {
    return res.status(409).json({
      message: "An open help request already exists for this employee and task",
      request: existingRequest,
    });
  }

  let helpRequest;

  try {
    helpRequest = await TeamHelpRequest.create({
      task: assignment._id,
      requestedBy: req.employee._id,
      helper: helper._id,
      manager: managerEmployee.user,
      reason: reason.trim(),
      status: "Pending Helper",
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "An open help request already exists",
      });
    }

    throw error;
  }

  const populatedRequest = await TeamHelpRequest.findById(
    helpRequest._id
  )
    .populate("task", "title status progress dueDate")
    .populate({
      path: "requestedBy",
      select: "employeeId personal department designation user",
      populate: { path: "user", select: "name email" },
    })
    .populate({
      path: "helper",
      select: "employeeId personal department designation user",
      populate: { path: "user", select: "name email" },
    })
    .populate("manager", "name email");

  return res.status(201).json({
    message: "Help request sent to the selected employee",
    request: populatedRequest,
  });
});

// =====================================
// HELPER ACCEPT OR DECLINE REQUEST
// Only the selected helper can respond
// =====================================

export const respondToHelpRequest = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found",
    });
  }

  if (!isValidId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid help request ID",
    });
  }

  const { decision, note = "" } = req.body || {};

  if (!["accepted", "declined"].includes(decision)) {
    return res.status(400).json({
      message: "Decision must be accepted or declined",
    });
  }

  if (!isStr(note) || note.trim().length > 500) {
    return res.status(400).json({
      message: "Response note must be a string of up to 500 characters",
    });
  }

  const newStatus =
    decision === "accepted"
      ? "Pending Manager"
      : "Declined by Helper";

  const helpRequest = await TeamHelpRequest.findOneAndUpdate(
    {
      _id: req.params.id,
      helper: req.employee._id,
      status: "Pending Helper",
    },
    {
      $set: {
        status: newStatus,
        "helperResponse.decision": decision,
        "helperResponse.note": note.trim(),
        "helperResponse.respondedAt": new Date(),
      },
    },
    { returnDocument: "after", runValidators: true }
  )
    .populate("task", "title status progress")
    .populate("requestedBy", "employeeId personal")
    .populate("helper", "employeeId personal")
    .populate("manager", "name email");

  if (!helpRequest) {
    return res.status(404).json({
      message:
        "Pending help request not found, or you are not the selected helper",
    });
  }

  return res.status(200).json({
    message:
      decision === "accepted"
        ? "Help request accepted and sent to the manager for approval"
        : "Help request declined",
    request: helpRequest,
  });
});

// =====================================
// MANAGER / HR APPROVE OR REJECT REQUEST
// Only the assigned manager or admin can respond
// =====================================

export const respondToManagerHelpRequest = wrap(async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid help request ID",
    });
  }

  if (!["hr", "manager"].includes(req.user.role)) {
    return res.status(403).json({
      message: "You are not authorized to review help requests",
    });
  }

  const { decision, note = "" } = req.body || {};

  if (!["approved", "rejected"].includes(decision)) {
    return res.status(400).json({
      message: "Decision must be approved or rejected",
    });
  }

  if (!isStr(note) || note.trim().length > 500) {
    return res.status(400).json({
      message: "Manager note must be a string of up to 500 characters",
    });
  }

  const helpRequest = await TeamHelpRequest.findOne({
    _id: req.params.id,
    status: "Pending Manager",
  });

  if (!helpRequest) {
    return res.status(404).json({
      message: "Pending manager approval request not found",
    });
  }

  if (
    req.user.role === "manager" &&
    String(helpRequest.manager) !== String(req.user._id)
  ) {
    return res.status(403).json({
      message: "You can review only requests assigned to you",
    });
  }

  if (decision === "rejected") {
    const rejectedRequest = await TeamHelpRequest.findOneAndUpdate(
      {
        _id: helpRequest._id,
        status: "Pending Manager",
      },
      {
        $set: {
          status: "Rejected by Manager",
          "managerResponse.decision": "rejected",
          "managerResponse.note": note.trim(),
          "managerResponse.respondedBy": req.user._id,
          "managerResponse.respondedAt": new Date(),
        },
      },
      { returnDocument: "after", runValidators: true }
    );

    if (!rejectedRequest) {
      return res.status(409).json({
        message: "This request has already been reviewed",
      });
    }

    return res.status(200).json({
      message: "Help request rejected",
      request: rejectedRequest,
    });
  }

  // Verify the task and helper again at approval time.
const requester = await Employee.findOne({
  _id: helpRequest.requestedBy,
  manager: { $exists: true, $ne: null },
}).select("_id manager");

if (!requester) {
  return res.status(400).json({
    message: "The original requester is no longer eligible",
  });
}



const managerEmployee = await Employee.findOne({
  _id: requester.manager,
  user: req.user._id,
}).select("_id");

if (!managerEmployee) {
  return res.status(400).json({
    message: "The requester no longer reports to this manager",
  });
}

const assignment = await TaskAssignment.findOne({
  _id: helpRequest.task,
  assignedTo: requester._id,
  isActive: true,
  status: { $ne: "Completed" },
});

if (!assignment) {
  return res.status(400).json({
    message: "The task is no longer active or assigned to the original requester",
  });
}

const helper = await Employee.findOne({
  _id: helpRequest.helper,
  manager: requester.manager,
  employmentStatus: { $in: ELIGIBLE_STATUSES },
});

if (!helper) {
  return res.status(400).json({
    message: "The selected helper is no longer eligible or in the same reporting group",
  });
}
  const alreadyAdded = assignment.helpers.some(
    (item) => String(item.employee) === String(helper._id)
  );

  // Change the request state first, so competing manager decisions
  // cannot both succeed.
  const approvedRequest = await TeamHelpRequest.findOneAndUpdate(
    {
      _id: helpRequest._id,
      status: "Pending Manager",
    },
    {
      $set: {
        status: "Approved",
        "managerResponse.decision": "approved",
        "managerResponse.note": note.trim(),
        "managerResponse.respondedBy": req.user._id,
        "managerResponse.respondedAt": new Date(),
      },
    },
    { returnDocument: "after", runValidators: true }
  );

  if (!approvedRequest) {
    return res.status(409).json({
      message: "This request has already been reviewed",
    });
  }

  try {
    if (!alreadyAdded) {
      const updateResult = await TaskAssignment.updateOne(
        {
          _id: assignment._id,
          isActive: true,
          status: { $ne: "Completed" },
          "helpers.employee": { $ne: helper._id },
        },
        {
          $push: {
            helpers: {
              employee: helper._id,
              approvedBy: req.user._id,
              approvedAt: new Date(),
            },
          },
        }
      );

      // A concurrent update may have changed the assignment.
      if (updateResult.matchedCount === 0) {
        const latestAssignment = await TaskAssignment.findOne({
          _id: assignment._id,
          isActive: true,
          status: { $ne: "Completed" },
          "helpers.employee": helper._id,
        }).select("_id");

        if (!latestAssignment) {
          throw new Error(
            "Task changed before helper access could be granted"
          );
        }
      }
    }
  } catch (error) {
    // Roll back the request state if helper access could not be granted.
    await TeamHelpRequest.updateOne(
      {
        _id: approvedRequest._id,
        status: "Approved",
      },
      {
        $set: {
          status: "Pending Manager",
          "managerResponse.decision": null,
          "managerResponse.note": "",
          "managerResponse.respondedBy": null,
          "managerResponse.respondedAt": null,
        },
      }
    );

    throw error;
  }

  const populatedRequest = await TeamHelpRequest.findById(
    approvedRequest._id
  )
    .populate("task", "title status progress")
    .populate("requestedBy", "employeeId personal")
    .populate("helper", "employeeId personal")
    .populate("manager", "name email")
    .populate("managerResponse.respondedBy", "name email");

  return res.status(200).json({
    message: "Help request approved. Helper access has been granted.",
    request: populatedRequest,
  });
});

// =====================================
// REVOKE APPROVED HELPER
// HR: Any approved request
// Manager: Only requests for current reports
// =====================================

export const revokeHelpRequest = wrap(async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid help request ID",
    });
  }

  if (!["hr", "manager"].includes(req.user.role)) {
    return res.status(403).json({
      message: "You are not authorized to revoke helper access",
    });
  }

  const { note = "" } = req.body || {};

  if (!isStr(note) || note.trim().length > 500) {
    return res.status(400).json({
      message: "Revocation note must be a string of up to 500 characters",
    });
  }

  const helpRequest = await TeamHelpRequest.findOne({
    _id: req.params.id,
    status: "Approved",
  });

  if (!helpRequest) {
    return res.status(404).json({
      message: "Approved help request not found",
    });
  }

  // A manager can revoke only while the requester
  // still reports to that same manager.
  if (req.user.role === "manager") {
    const requester = await Employee.findOne({
      _id: helpRequest.requestedBy,
      manager: { $exists: true, $ne: null },
      employmentStatus: { $in: ELIGIBLE_STATUSES },
    }).select("_id manager");

    if (!requester) {
      return res.status(403).json({
        message: "The original requester is no longer eligible",
      });
    }

    const managerEmployee = await Employee.findOne({
      _id: requester.manager,
      user: req.user._id,
      employmentStatus: { $in: ELIGIBLE_STATUSES },
    }).select("_id");

if (!managerEmployee) {
      return res.status(403).json({
        message: "You can revoke helpers only for employees who currently report to you",
      });
    }
  }

  // Confirm the task record still exists.
  const assignment = await TaskAssignment.findById(
    helpRequest.task
  ).select("_id");

  if (!assignment) {
    return res.status(404).json({
      message: "The associated task assignment was not found",
    });
  }

  // Claim the revocation so another request cannot
  // process the same approved request simultaneously.
  const revokedRequest = await TeamHelpRequest.findOneAndUpdate(
    {
      _id: helpRequest._id,
      status: "Approved",
    },
    {
      $set: {
        status: "Revoked",
        "revocation.note": note.trim(),
        "revocation.revokedBy": req.user._id,
        "revocation.revokedAt": new Date(),
      },
    },
    { returnDocument: "after", runValidators: true }
  );

  if (!revokedRequest) {
    return res.status(409).json({
      message: "This help request has already been processed",
    });
  }

  try {
    // Remove only this helper. The original task owner
    // and all other approved helpers remain unchanged.
    const updateResult = await TaskAssignment.updateOne(
      { _id: helpRequest.task },
      {
        $pull: {
          helpers: {
            employee: helpRequest.helper,
          },
        },
      }
    );

    if (updateResult.matchedCount === 0) {
      throw new Error("Task assignment was not found during revocation");
    }
  } catch (error) {
    // Restore the request if helper removal fails.
    await TeamHelpRequest.updateOne(
      {
        _id: revokedRequest._id,
        status: "Revoked",
      },
      {
        $set: {
          status: "Approved",
          "revocation.note": "",
          "revocation.revokedBy": null,
          "revocation.revokedAt": null,
        },
      }
    );

    throw error;
  }

  const populatedRequest = await TeamHelpRequest.findById(
    revokedRequest._id
  )
    .populate("task", "title status progress")
    .populate("requestedBy", "employeeId personal")
    .populate("helper", "employeeId personal")
    .populate("manager", "name email")
    .populate("managerResponse.respondedBy", "name email")
    .populate("revocation.revokedBy", "name email");

  return res.status(200).json({
    message: "Helper access revoked successfully",
    request: populatedRequest,
  });
});

// =====================================
// CANCEL HELP REQUEST
// Only requester can cancel pending requests
// =====================================

export const cancelHelpRequest = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found",
    });
  }

  if (!isValidId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid help request ID",
    });
  }

  const cancelledRequest = await TeamHelpRequest.findOneAndUpdate(
    {
      _id: req.params.id,
      requestedBy: req.employee._id,
      status: { $in: OPEN_STATUSES },
    },
    {
      $set: {
        status: "Cancelled",
      },
    },
    { returnDocument: "after", runValidators: true }
  )
    .populate("task", "title status")
    .populate("requestedBy", "employeeId personal")
    .populate("helper", "employeeId personal")
    .populate("manager", "name email");

  if (!cancelledRequest) {
    return res.status(404).json({
      message:
        "Pending help request not found, or you are not its requester",
    });
  }

  return res.status(200).json({
    message: "Help request cancelled successfully",
    request: cancelledRequest,
  });
});
