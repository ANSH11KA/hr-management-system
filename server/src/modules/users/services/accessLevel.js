// What a user's permission codes say about their reach, instead of role
// names. Pure.
//   team level:         any *.team.* permission (managers by default)
//   organisation level: any *.org.read permission (HR by default)

export const isTeamLevel = (code) => /\.team\./.test(String(code));
export const isOrgLevel = (code) => /\.org\.read$/.test(String(code));

export const hasTeamLevel = (codes = []) => codes.some(isTeamLevel);
export const hasOrgLevel = (codes = []) => codes.some(isOrgLevel);

// The manager login is for team-level users without organisation reach;
// everyone else (employees, HR) uses the normal login.
export const usesManagerLogin = (codes = []) => hasTeamLevel(codes) && !hasOrgLevel(codes);
export const loginPathFor = (codes = []) => (usesManagerLogin(codes) ? "/manager-login" : "/login");

export const ACTIVE_EMPLOYMENT = Object.freeze(["active", "probation"]);

// Who may be someone's reporting manager: an active (or probation)
// employee whose login is active and holds a team-level permission.
//   { employee, user (the employee's User, or null), codes (the user's) }
export const managerEligibility = ({ employee, user, codes = [] }) => {
  if (!employee || !ACTIVE_EMPLOYMENT.includes(employee.employmentStatus)) return { ok: false, reason: "not an active employee" };
  if (!user || user.isActive === false) return { ok: false, reason: "has no active login" };
  if (!hasTeamLevel(codes)) return { ok: false, reason: "holds no team-level permission" };
  return { ok: true, reason: "" };
};
