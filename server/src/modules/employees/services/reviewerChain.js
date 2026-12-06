import Employee from "../models/Employee.js";
import User from "../../users/models/User.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";

// Whether someone above an employee in the manager chain can review their
// requests: an active or probation employee, with an active user account
// that holds `permission` (leave.review, attendance.regularisation.review).
//
// Walks up Employee.manager, directly and further up. Stops at an inactive
// employee, as getSubordinateIds (leaveService) does: a reviewer above an
// inactive manager doesn't count the employee among their reports, so
// they couldn't approve anyway. Used for an HR user's own requests: when
// nobody in the chain can review, the request goes to HR (any HR user
// except the requester) instead of waiting for no one.
//
// deps: for tests.
export const chainHasReviewer = async (
  employeeId,
  permission,
  {
    session = null,
    EmployeeModel = Employee,
    UserModel = User,
    permissionsOf = (userId) => getUserPermissionCodes(userId),
    maxDepth = 25,
  } = {}
) => {
  const start = await EmployeeModel.findById(employeeId).select("manager").session(session).lean();
  const visited = new Set([String(employeeId)]);
  let next = start?.manager || null;

  for (let depth = 0; next && depth < maxDepth; depth += 1) {
    if (visited.has(String(next))) return false; // a loop in the reporting lines
    visited.add(String(next));

    const manager = await EmployeeModel.findById(next).select("user manager employmentStatus").session(session).lean();
    if (!manager || !["active", "probation"].includes(manager.employmentStatus)) return false;

    if (manager.user) {
      const account = await UserModel.findById(manager.user).select("isActive").session(session).lean();
      if (account && account.isActive !== false && (await permissionsOf(manager.user)).includes(permission)) return true;
    }
    next = manager.manager || null;
  }
  return false;
};
