// Rules for src/scripts/grantPermission.js (pure, tested). The script
// itself talks to the database.
//
// A grant is a User.directPermissions entry (permissionService adds active
// direct permissions to what the user's roles give; a denial still wins).

import { PERMISSION_CODES } from "../permissionDefaults.js";
import { isSensitive } from "../permissionCatalogue.js";

const USAGE =
  "Usage: <email> <permission> [--reason \"why\"] | --revoke <email> <permission> [--reason \"why\"] | --list <permission>\n" +
  "  --reason is required for sensitive permissions (payroll, salary, DSC secrets, approvals).\n" +
  "  e.g. npm run prod -- src/scripts/grantPermission.js someone@company.com dsc.secret.read --reason \"Holds the DSC register\"";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// -> { mode: "grant" | "revoke", email, code, reason } | { mode: "list", code } | { error }
export const parseGrantArgs = (argv = []) => {
  // --reason "text" or --reason=text
  let reason = "";
  const args = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i]);
    if (arg === "--reason") {
      if (i + 1 >= argv.length) return { error: `--reason needs the reason after it.\n${USAGE}` };
      reason = String(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--reason=")) reason = arg.slice("--reason=".length);
    else args.push(arg);
  }
  reason = reason.trim();
  const flags = args.filter((arg) => arg.startsWith("--"));
  const rest = args.filter((arg) => !arg.startsWith("--"));
  const unknown = flags.filter((flag) => !["--revoke", "--list"].includes(flag));
  if (unknown.length) return { error: `Unknown option ${unknown[0]}.\n${USAGE}` };
  if (flags.length > 1) return { error: `Use one of --revoke or --list.\n${USAGE}` };

  const checkCode = (code) => (PERMISSION_CODES.includes(code) ? "" : `Unknown permission "${code}". It must be one of the catalogue's codes (permissionDefaults.js).`);

  if (flags[0] === "--list") {
    if (rest.length !== 1) return { error: `--list takes one permission.\n${USAGE}` };
    return checkCode(rest[0]) ? { error: checkCode(rest[0]) } : { mode: "list", code: rest[0] };
  }

  if (rest.length !== 2) return { error: `Give an email and a permission.\n${USAGE}` };
  const email = rest[0].trim().toLowerCase();
  if (!EMAIL.test(email)) return { error: `"${rest[0]}" isn't an email address.\n${USAGE}` };
  if (checkCode(rest[1])) return { error: checkCode(rest[1]) };
  if (isSensitive(rest[1]) && reason.length < 5) return { error: `${rest[1]} is a sensitive permission: give a reason with --reason "..." (at least 5 characters). It is kept in the access audit.` };
  if (reason.length > 500) return { error: "The reason must not exceed 500 characters." };
  return { mode: flags[0] === "--revoke" ? "revoke" : "grant", email, code: rest[1], reason };
};

const has = (ids = [], id) => ids.some((item) => String(item) === String(id));

// What a grant or revoke will do to the user, before writing:
//   { change: "add" | "remove" | "none", message, warning? }
export const planGrant = ({ mode, user, permission, hasThroughRole = false }) => {
  const direct = has(user.directPermissions, permission._id);
  const denied = has(user.deniedPermissions, permission._id);
  const who = user.email;

  if (mode === "grant") {
    const warning = denied ? `${who} also has ${permission.code} denied, and a denial wins: they still won't have it until the denial is removed.` : undefined;
    if (permission.isActive === false) return { change: "none", message: `${permission.code} is switched off in the catalogue; granting it would do nothing. Nothing was changed.` };
    if (direct) return { change: "none", message: `${who} already has ${permission.code} granted directly. Nothing was changed.`, warning };
    return { change: "add", message: `Granted ${permission.code} to ${who}.`, warning };
  }

  if (!direct) {
    const message = hasThroughRole
      ? `${who} has no direct grant of ${permission.code}; they get it through a role, which this script doesn't change. Nothing was changed.`
      : `${who} has no direct grant of ${permission.code}. Nothing was changed.`;
    return { change: "none", message };
  }
  return {
    change: "remove",
    message: `Revoked the direct grant of ${permission.code} from ${who}.`,
    warning: hasThroughRole ? `${who} still has ${permission.code} through a role.` : undefined,
  };
};

// --list rows, sorted by email: "email (name) — direct grant, role hr [inactive] [denied]".
export const describeHolders = (rows = []) =>
  [...rows]
    .sort((a, b) => a.email.localeCompare(b.email))
    .map((row) => {
      const sources = [row.direct && "direct grant", ...(row.roles || []).map((role) => `role ${role}`)].filter(Boolean).join(", ");
      const flags = [row.isActive === false && "inactive user", row.denied && "denied: doesn't have it"].filter(Boolean);
      return `  ${row.email}${row.name ? ` (${row.name})` : ""} — ${sources || "no source"}${flags.length ? ` [${flags.join("; ")}]` : ""}`;
    });
