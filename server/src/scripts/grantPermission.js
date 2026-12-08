// Grant, revoke or list one permission per user (User.directPermissions),
// e.g. dsc.secret.read or organization.company.approve, which no role has
// by default.
//
//   npm run prod -- src/scripts/grantPermission.js <email> <permission>
//   npm run prod -- src/scripts/grantPermission.js --revoke <email> <permission>
//   npm run prod -- src/scripts/grantPermission.js --list <permission>
//
// On production only through npm run prod (scripts-dev/prod.mjs asks you to
// type the database name); `node src/scripts/grantPermission.js ...` runs
// on the dev database (hrms_dev). The permission must already be in the
// catalogue: run init:permissions first after adding a new one.
//
// --revoke removes only the direct grant; a role that includes the
// permission still gives it (the output says so).
// --list reads only: everyone who has the permission and how (direct
// grant, role), including inactive users and denials.
//
// Grants and revokes go through the same rules code as the User access
// screen (userAccessService.applyAccessChange) and are written to the
// access audit as a script change, with this computer's account name and
// the database name. Sensitive permissions need --reason "..." and notify
// every holder of user.access.manage. The last holder of role.manage
// can't lose it.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";
import os from "node:os";

import { runScript } from "../config/runScript.js";
import User from "../modules/users/models/User.js";
import Role from "../modules/users/models/Role.js";
import Permission from "../modules/users/models/Permission.js";
import { getUserPermissionCodes, legacyRoleDefaults } from "../modules/users/services/permissionService.js";
import { describeHolders, parseGrantArgs, planGrant } from "../modules/users/services/permissionGrant.js";
import { applyAccessChange } from "../modules/users/services/userAccessService.js";

const args = parseGrantArgs(process.argv.slice(2));
if (args.error) {
  console.error(args.error);
  process.exit(1);
}

// No index builds or collection creation from this script.
mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const findPermission = async (code) => {
  const permission = await Permission.findOne({ code }).select("code isActive").lean();
  if (!permission) throw new Error(`${code} isn't in this database's permission catalogue yet. Run init:permissions first. Nothing was changed.`);
  return permission;
};

// Role codes (active) of this user that include the permission.
const rolesGranting = async (user, permission) => {
  const roles = await Role.find({ $or: [{ _id: { $in: user.roles || [] } }, ...(user.role ? [{ code: user.role }] : [])] })
    .select("code isActive permissions")
    .lean();
  const codes = roles
    .filter((role) => role.isActive !== false && (role.permissions || []).some((id) => String(id) === String(permission._id)))
    .map((role) => role.code);
  // A legacy role with no Role document gives its defaults.
  if (legacyRoleDefaults(user.role, roles.map((role) => role.code)).includes(permission.code)) codes.push(`${user.role} (defaults)`);
  return codes;
};

const scriptAccount = () => {
  try {
    return os.userInfo().username || "";
  } catch {
    return process.env.USERNAME || process.env.USER || "";
  }
};

const changeOne = async ({ mode, email, code, reason }) => {
  const permission = await findPermission(code);
  const user = await User.findOne({ email }).select("email name isActive role roles directPermissions deniedPermissions").lean();
  if (!user) throw new Error(`No user with the email ${email}. Nothing was changed.`);

  const viaRoles = await rolesGranting(user, permission);
  const plan = planGrant({ mode, user, permission, hasThroughRole: viaRoles.length > 0 });
  if (plan.change !== "none") console.log(`${plan.change === "add" ? "Granting" : "Revoking"} ${code} ${plan.change === "add" ? "to" : "from"} ${email}…`);
  if (plan.change !== "none") {
    await applyAccessChange(
      { email, action: plan.change === "add" ? "permission_granted" : "grant_removed", permission: code, reason },
      { via: "script", scriptAccount: scriptAccount(), database: mongoose.connection.name }
    );
    console.log(`Recorded in the access audit (script, ${scriptAccount() || "unknown account"}, ${mongoose.connection.name}).`);
  }

  console.log(plan.message);
  if (plan.warning) console.log(`Note: ${plan.warning}`);
  if (user.isActive === false) console.log(`Note: ${email} is an inactive user.`);
};

const list = async (code) => {
  const permission = await findPermission(code);
  const users = await User.find({}).select("email name isActive role roles directPermissions deniedPermissions").lean();
  const rows = [];
  for (const user of users) {
    const direct = (user.directPermissions || []).some((id) => String(id) === String(permission._id));
    const roles = await rolesGranting(user, permission);
    if (!direct && !roles.length) continue;
    const effective = (await getUserPermissionCodes(user._id, { user })).includes(code);
    rows.push({ email: user.email, name: user.name, isActive: user.isActive, direct, roles, denied: !effective });
  }
  console.log(`${code}${permission.isActive === false ? " (switched off in the catalogue)" : ""}: ${rows.length} user(s)`);
  for (const line of describeHolders(rows)) console.log(line);
};

await runScript("grantPermission", () => (args.mode === "list" ? list(args.code) : changeOne(args)), {
  timeoutMs: 120000,
  onTimeout: `Run with --list ${args.code} to see whether anything changed.`,
});
