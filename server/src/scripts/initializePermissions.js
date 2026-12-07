// Upserts the permission catalogue (with the plain descriptions from
// permissionCatalogue.js) and the three system roles (hr, manager,
// employee), and links users to their default role. Custom roles are never
// touched, so a re-run keeps HR's changes (test/permissionCatalogue.test.js).
//   npm run init:permissions
//   npm run init:permissions -- --dry-run   reads only: what would change
import "../config/dns.js";
import "../config/loadEnv.js";

import { runScript } from "../config/runScript.js";
import { linkUsersToDefaultRoles } from "../modules/users/services/roleLinking.js";
import Role from "../modules/users/models/Role.js";
import Permission from "../modules/users/models/Permission.js";
import {
  DEFAULT_ROLE_NAMES,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_DEFINITIONS,
} from "../modules/users/permissionDefaults.js";
import { PERMISSION_DESCRIPTIONS } from "../modules/users/permissionCatalogue.js";

// Catalogue and default role permissions: modules/users/permissionDefaults.js.
const permissionDefinitions = PERMISSION_DEFINITIONS;
const rolePermissionCodes = DEFAULT_ROLE_PERMISSIONS;

const dryRun = process.argv.includes("--dry-run");

// Reads only: what a real run would create or change.
const preview = async () => {
  const existing = await Permission.find({ code: { $in: permissionDefinitions.map(([, code]) => code) } })
    .select("code name module action description isActive")
    .lean();
  const byCode = new Map(existing.map((permission) => [permission.code, permission]));
  const missing = permissionDefinitions.filter(([, code]) => !byCode.has(code)).map(([, code]) => code);
  const changed = permissionDefinitions
    .filter(([name, code, module, action]) => {
      const current = byCode.get(code);
      return current && (current.name !== name || current.module !== module || current.action !== action || (current.description || "") !== (PERMISSION_DESCRIPTIONS[code] || "") || current.isActive === false);
    })
    .map(([, code]) => code);
  console.log(`[dry run] Permissions: ${permissionDefinitions.length} in the catalogue; ${missing.length} would be created, ${changed.length} updated.`);
  for (const code of missing) console.log(`  + ${code}`);
  for (const code of changed) console.log(`  ~ ${code}`);

  const codeById = new Map(existing.map((permission) => [String(permission._id), permission.code]));
  for (const [code, wanted] of Object.entries(rolePermissionCodes)) {
    const role = await Role.findOne({ code }).select("permissions").lean();
    if (!role) {
      console.log(`[dry run] Role ${code}: would be created with ${wanted.length} permissions.`);
      continue;
    }
    const has = new Set((role.permissions || []).map((id) => codeById.get(String(id))).filter(Boolean));
    const added = wanted.filter((item) => !has.has(item));
    const removed = [...has].filter((item) => !wanted.includes(item));
    console.log(`[dry run] Role ${code}: ${wanted.length} permissions; +${added.length} -${removed.length}.${added.length ? ` Adds: ${added.join(", ")}.` : ""}${removed.length ? ` Removes: ${removed.join(", ")}.` : ""}`);
  }

  const { roles: unlinkedRoles, missingRoles } = await linkUsersToDefaultRoles({ codes: Object.keys(rolePermissionCodes), dryRun: true });
  const unlinked = unlinkedRoles.reduce((sum, item) => sum + item.users.length, 0);
  const waiting = missingRoles.length ? ` Users of ${missingRoles.join(", ")} are linked once their role is created.` : "";
  console.log(`[dry run] ${unlinked} user account(s) would be linked to their default role.${waiting} Nothing was written.`);
};

const initializePermissions = async () => {
  if (dryRun) return preview();

  console.log("Creating/updating permissions...");

  const permissionIds = new Map();

  for (const [name, code, module, action] of permissionDefinitions) {
    const permission = await Permission.findOneAndUpdate(
      { code },
      {
        $set: { name, module, action, description: PERMISSION_DESCRIPTIONS[code] || "", isActive: true },
      },
      { upsert: true, returnDocument: "after", runValidators: true }
    );

    permissionIds.set(code, permission._id);
  }

  console.log(`Processed ${permissionIds.size} permissions.`);

  console.log("Creating/updating default roles...");

  const roleIds = new Map();

  for (const [code, permissionCodes] of Object.entries(rolePermissionCodes)) {
    const permissions = permissionCodes
      .map((permissionCode) => permissionIds.get(permissionCode))
      .filter(Boolean);

    const role = await Role.findOneAndUpdate(
      { code },
      {
        $set: {
          name: DEFAULT_ROLE_NAMES[code] || code,
          description: `Default ${code} role`,
          permissions,
          isSystem: true,
          isActive: true,
        },
        $setOnInsert: { createdBy: null, updatedBy: null },
      },
      { upsert: true, returnDocument: "after", runValidators: true }
    );

    roleIds.set(code, role._id);
    console.log(`Role ${code}: ${permissions.length} permissions.`);
  }

  console.log("Linking existing users to their default roles...");

  const { roles: linkedRoles } = await linkUsersToDefaultRoles({ codes: [...roleIds.keys()] });
  const updatedUsers = linkedRoles.reduce((sum, item) => sum + item.linked, 0);

  console.log(`Updated ${updatedUsers} existing user accounts.`);
  console.log("Permission initialization completed.");
};

await runScript("Permission initialization", initializePermissions, { timeoutMs: 10 * 60 * 1000 });
