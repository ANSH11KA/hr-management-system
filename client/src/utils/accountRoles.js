// Which roles a signed-in user has, by the same rule as the server's
// authorize() (server/src/middleware/auth.js): the account type (user.role)
// or an active role given on User access (user.roles, from /auth/me, which
// lists only active roles). So an employee given the HR role on User access
// counts as HR everywhere, like an account created as HR.
//
// The only place in the client that reads user.role: everything else uses
// these (server/test/clientRoleChecks.test.js fails on a new direct check).

export const userRoles = (user) => [...new Set([...(Array.isArray(user?.roles) ? user.roles : []), user?.role].filter(Boolean))];

export const hasRole = (user, code) => userRoles(user).includes(code);

// The highest of hr > manager > employee, for screens that show one view:
// HR's organisation view, a manager's team view, or an employee's own.
export const accessLevel = (user) => (hasRole(user, "hr") ? "hr" : hasRole(user, "manager") ? "manager" : "employee");

export const ACCESS_LABEL = Object.freeze({ hr: "HR", manager: "Manager", employee: "Employee" });
export const accessLabel = (user) => ACCESS_LABEL[accessLevel(user)];
