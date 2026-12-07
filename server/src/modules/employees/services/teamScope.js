import Employee from "../models/Employee.js";

// Data scope shared by tasks, help requests, DARs, performance and the
// dashboard (and, through leaveService, by leave and attendance):
//   org  - everyone (the feature's *.org.read permission)
//   team - the user's own records plus their direct and indirect reports
//          (*.team.read)
//   own  - the user's own records only
// Identity always comes from req.employee, never the request body.

export const ACTIVE_STATUSES = Object.freeze(["active", "probation"]);

// Direct and indirect reports of a manager (Employee id). By default only
// active and probation employees, and the walk stops at anyone else.
// includeInactive keeps exited and inactive reports too, for history views
// (a manager still sees the DARs of someone who has left).
export const getSubordinateIds = async (managerId, { includeInactive = false, session = null } = {}) => {
  const visited = new Set([String(managerId)]);
  const subordinateIds = [];
  let currentLevel = [managerId];

  while (currentLevel.length) {
    const filter = { manager: { $in: currentLevel } };
    if (!includeInactive) filter.employmentStatus = { $in: [...ACTIVE_STATUSES] };

    let query = Employee.find(filter).select("_id");
    if (session && typeof query.session === "function") query = query.session(session);
    const employees = await query;

    const nextLevel = [];
    for (const employee of employees) {
      const id = String(employee._id);
      if (!visited.has(id)) {
        visited.add(id);
        subordinateIds.push(employee._id);
        nextLevel.push(employee._id);
      }
    }
    currentLevel = nextLevel;
  }

  return subordinateIds;
};

// "org", "team" or "own" from the user's permission codes.
export const scopeLevel = (permissions = [], { org, team } = {}) => {
  if (org && permissions.includes(org)) return "org";
  if (team && permissions.includes(team)) return "team";
  return "own";
};

// The employees whose records the user may see.
//   { level, employeeIds }  employeeIds null = everyone
export const scopedEmployeeIds = async ({
  permissions = [],
  employee = null,
  org,
  team,
  includeInactive = false,
  subordinatesOf = getSubordinateIds,
} = {}) => {
  const level = scopeLevel(permissions, { org, team });
  if (level === "org") return { level, employeeIds: null };

  const self = employee?._id ? [employee._id] : [];
  if (level === "team" && employee?._id) {
    const reports = await subordinatesOf(employee._id, { includeInactive });
    return { level, employeeIds: [...self, ...reports] };
  }
  return { level, employeeIds: self };
};

export const sameId = (a, b) => a != null && b != null && String(a?._id ?? a) === String(b?._id ?? b);

export const inScope = (employeeIds, id) => employeeIds === null || (employeeIds || []).some((item) => sameId(item, id));

// A Mongo filter on `field` for the scope (nothing for org).
export const scopeFilter = (employeeIds, field = "employee") => (employeeIds === null ? {} : { [field]: { $in: employeeIds } });

const forbidden = (message) => Object.assign(new Error(message), { status: 403 });

export const assertInScope = (employeeIds, id, message = "This record is outside your scope.") => {
  if (!inScope(employeeIds, id)) throw forbidden(message);
};

// The one rule for review, approval and rating actions: nobody acts on
// their own record. actor and owner are Employee ids (or documents).
export const assertNotOwnRecord = (actor, owner, message = "You can't review, approve or rate your own record.") => {
  if (sameId(actor, owner)) throw forbidden(message);
};
