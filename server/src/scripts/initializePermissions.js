
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { connectDB } from "../config/db.js";
import User from "../modules/users/models/User.js";
import Role from "../modules/users/models/Role.js";
import Permission from "../modules/users/models/Permission.js";
import {
  DEFAULT_ROLE_NAMES,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_DEFINITIONS,
} from "../modules/users/permissionDefaults.js";

// Catalogue and default role permissions: modules/users/permissionDefaults.js.
const permissionDefinitions = PERMISSION_DEFINITIONS;
const rolePermissionCodes = DEFAULT_ROLE_PERMISSIONS;

const initializePermissions = async () => {
  await connectDB();

  console.log("Creating/updating permissions...");

  const permissionIds = new Map();

  for (const [name, code, module, action] of permissionDefinitions) {
    const permission = await Permission.findOneAndUpdate(
      { code },
      {
        $set: { name, module, action, isActive: true },
        $setOnInsert: { description: "" },
      },
      { upsert: true, new: true, runValidators: true }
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
      { upsert: true, new: true, runValidators: true }
    );

    roleIds.set(code, role._id);
    console.log(`Role ${code}: ${permissions.length} permissions.`);
  }

  console.log("Linking existing users to their default roles...");

  let updatedUsers = 0;

  for (const [code, roleId] of roleIds.entries()) {
    const result = await User.updateMany(
      { role: code, roles: { $ne: roleId } },
      { $addToSet: { roles: roleId } }
    );

    updatedUsers += result.modifiedCount || 0;
  }

  console.log(`Updated ${updatedUsers} existing user accounts.`);
  console.log("Permission initialization completed.");
};

try {
  await initializePermissions();
} catch (error) {
  console.error("Permission initialization failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
