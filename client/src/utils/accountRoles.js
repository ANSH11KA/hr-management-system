// The name shown for the signed-in person's access (account block, Profile).
// Nothing else in the client looks at roles: screens, route guards and the
// side menu decide by permissions (utils/access.js, utils/menu.js), and
// server/test/clientRoleChecks.test.js fails on a role check anywhere else.
//
// Roles, by the same rule as the server's authorize(): the account type
// (user.role) or an active role given on User access (user.roles; user.roleList
// has their names, in the order given).

export const userRoles = (user) => [...new Set([...(Array.isArray(user?.roles) ? user.roles : []), user?.role].filter(Boolean))];

const BUILT_IN = Object.freeze({ hr: "HR", manager: "Manager", employee: "Employee" });

// Several roles: HR, else Manager, else the first custom role given (by its
// name), else Employee.
export const accessLabel = (user) => {
  const roles = userRoles(user);
  if (roles.includes("hr")) return BUILT_IN.hr;
  if (roles.includes("manager")) return BUILT_IN.manager;
  const custom = (Array.isArray(user?.roleList) ? user.roleList : []).find((role) => role?.code && !BUILT_IN[role.code] && role.name);
  return custom ? custom.name : BUILT_IN.employee;
};
