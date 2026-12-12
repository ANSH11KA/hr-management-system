// What the signed-in user may see, from their permission codes (user.permissions
// from /auth/me), the same codes the server checks. Screens pick their view
// with these, never with a role name, so a custom role works wherever its
// permissions say it should (server/test/clientRoleChecks.test.js).

const codesOf = (user) => new Set(Array.isArray(user?.permissions) ? user.permissions : []);

export const can = (user, code) => codesOf(user).has(code);
export const canAny = (user, codes) => {
  const held = codesOf(user);
  return codes.some((code) => held.has(code));
};

// Organisation, team or own view of an area, like the server's scopeLevel():
// "org" with the org permission, "team" with the team one, else "own" (or ""
// when an own permission is named and not held either).
export const scopeOf = (user, { org, team, own } = {}) => {
  const held = codesOf(user);
  if (org && held.has(org)) return "org";
  if (team && held.has(team)) return "team";
  if (own === undefined || held.has(own)) return "own";
  return "";
};

// The areas whose screens have an organisation / team / own view. Employees:
// the server lists everyone with employee.update and a manager's reports
// with employee.read (employees/controllers/employee.js).
export const SCOPES = Object.freeze({
  attendance: { org: "attendance.org.read", team: "attendance.team.read", own: "attendance.own.read" },
  leave: { org: "leave.org.read", team: "leave.team.read", own: "leave.own.read" },
  tasks: { org: "task_assignment.org.read", team: "task_assignment.team.read", own: "task_assignment.read" },
  dar: { org: "dar.org.read", team: "dar.team.read", own: "dar.own.read" },
  employees: { org: "employee.update", team: "employee.read" },
});
