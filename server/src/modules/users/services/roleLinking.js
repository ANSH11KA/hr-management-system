import Role from "../models/Role.js";
import User from "../models/User.js";

// Links users to the Role document of their legacy role (User.role ->
// User.roles), as Create employee does for new users. Idempotent: only
// users not yet linked are touched ($addToSet).
//
// codes: role codes to check (the default roles). dryRun: reads only.
// -> { roles: [{ code, users: [{ _id, email }], linked }], missingRoles }
//    missingRoles: codes with no Role document (run init:permissions).
export const linkUsersToDefaultRoles = async ({ codes, dryRun = false, RoleModel = Role, UserModel = User } = {}) => {
  const roles = [];
  const missingRoles = [];
  for (const code of codes) {
    const role = await RoleModel.findOne({ code }, { _id: 1 }, { lean: true });
    if (!role) {
      missingRoles.push(code);
      continue;
    }
    const filter = { role: code, roles: { $ne: role._id } };
    const users = await UserModel.find(filter, { email: 1 }, { lean: true, sort: { email: 1 } });
    let linked = 0;
    if (!dryRun && users.length) {
      const result = await UserModel.updateMany(filter, { $addToSet: { roles: role._id } });
      linked = result.modifiedCount || 0;
    }
    roles.push({ code, users, linked });
  }
  return { roles, missingRoles };
};
