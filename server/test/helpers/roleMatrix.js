// Role matrix (Day 7 step 2): the personas, and the result a route's guard
// chain should give each of them. Pure: no database. Used by
// test/roleMatrix.test.js (which checks the real middleware gives the same)
// and scripts-dev/roleMatrix.mjs (docs/ROLE_MATRIX.md).
import { DEFAULT_ROLE_PERMISSIONS } from "../../src/modules/users/permissionDefaults.js";
import { PROTECT } from "./routeTable.js";

// The custom role: an employee who is also given one extra permission.
export const CUSTOM_EXTRA = "organization.department.manage";

// Role documents as production has them after init:permissions, plus the
// custom role.
export const ROLES = Object.freeze({
  hr: { code: "hr", permissions: DEFAULT_ROLE_PERMISSIONS.hr },
  manager: { code: "manager", permissions: DEFAULT_ROLE_PERMISSIONS.manager },
  employee: { code: "employee", permissions: DEFAULT_ROLE_PERMISSIONS.employee },
  dept_admin: { code: "dept_admin", permissions: [CUSTOM_EXTRA] },
});

// key: column; role: User.role (account type); roles: Role documents held;
// employee: has an employee profile.
export const PERSONAS = Object.freeze([
  { key: "hr", label: "HR", role: "hr", roles: ["hr"], employee: true },
  // HR accounts may have no employee profile (CLAUDE.md, Auth).
  { key: "hr_noprofile", label: "HR, no employee profile", role: "hr", roles: ["hr"], employee: false },
  { key: "manager", label: "Manager", role: "manager", roles: ["manager"], employee: true },
  { key: "employee", label: "Employee", role: "employee", roles: ["employee"], employee: true },
  { key: "custom", label: `Employee + ${CUSTOM_EXTRA}`, role: "employee", roles: ["employee", "dept_admin"], employee: true },
  { key: "none", label: "No token", role: null, roles: [], employee: false, anonymous: true },
]);

export const codesOf = (persona) => [...new Set(persona.roles.flatMap((code) => ROLES[code].permissions))];

const parseCodes = (step) => step.replace(/^require(Any)?Permission\((.*)\)$/, "$2").split(", ");

// "pass" when the request gets through every guard to the handler,
// otherwise the status of the first guard that stops it (401 / 403).
export const expectedResult = (chain, persona) => {
  if (chain[0] !== PROTECT) return "pass";
  if (persona.anonymous) return 401;
  const codes = codesOf(persona);
  for (const step of chain.slice(1, -1)) {
    if (step.startsWith("requirePermission(")) {
      if (!codes.includes(parseCodes(step)[0])) return 403;
    } else if (step.startsWith("requireAnyPermission(")) {
      if (!parseCodes(step).some((code) => codes.includes(code))) return 403;
    } else if (step.startsWith("authorize(")) {
      const allowed = step.slice(10, -1).split(", ");
      if (!allowed.some((role) => role === persona.role || persona.roles.includes(role))) return 403;
    } else if (step === "middleware/auth.js#requireEmployeeProfile") {
      if (!persona.employee) return 403;
    } else if (step === "requireManagerProfile") {
      if (!codes.includes("leave.org.read") && !persona.employee) return 403;
    }
    // Uploads (multer) pass a request without a file.
  }
  return "pass";
};
