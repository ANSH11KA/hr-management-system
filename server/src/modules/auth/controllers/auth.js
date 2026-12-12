
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../../../modules/users/models/User.js";
import Employee from "../../../modules/employees/models/Employee.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { getUserPermissionCodes } from "../../../modules/users/services/permissionService.js";
import { loginPathFor, usesManagerLogin } from "../../../modules/users/services/accessLevel.js";
import {
  assertInviteUsable,
  hashInviteToken,
  invitePreview,
  isInviteToken,
  newPasswordError,
} from "../../../modules/users/services/inviteService.js";

const isStr = value => typeof value === "string";

// Dummy hash to reduce timing differences for unknown emails
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

// Safe public user response
// Safe public user response with assigned roles and effective permissions
const publicUser = async (user) => {
  const account = await User.findById(user._id)
    .select("role roles")
    .populate({
      path: "roles",
      match: { isActive: true },
      select: "name code",
    });

  const assignedRoles = new Set();

  // Preserve legacy role compatibility.
  if (user.role) {
    assignedRoles.add(user.role);
  }

  // Include all active assigned roles.
  for (const role of account?.roles || []) {
    if (role?.code) {
      assignedRoles.add(role.code);
    }
  }

  const permissions = await getUserPermissionCodes(user._id);

  // Own attendance, leave and the like need an Employee profile; HR
  // accounts may have none.
  const hasEmployeeProfile = Boolean(await Employee.exists({ user: user._id }));

  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    roles: [...assignedRoles],
    // Active roles given on User access, in the order given: the account
    // block shows a custom role's name (client utils/accountRoles.js).
    roleList: (account?.roles || []).filter((role) => role?.code).map((role) => ({ code: role.code, name: role.name })),
    permissions,
    hasEmployeeProfile,
    // Where to sign in again (e.g. after logging out).
    loginPath: loginPathFor(permissions),
  };
};

// Generate JWT
export const generateToken = user => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured.");
  }

  return jwt.sign(
    { id: user._id.toString() },
    process.env.JWT_SECRET,
    { expiresIn: "1d" }
  );
};

// Shared login validation
const validateCredentials = async (email, password) => {
  if (
    !isStr(email) ||
    !isStr(password) ||
    !email.trim() ||
    !password
  ) {
    return {
      error: "Email and password are required",
      status: 400,
    };
  }

  const normalizedEmail = email.trim().toLowerCase();

  const user = await User.findOne({
    email: normalizedEmail,
  }).select("+passwordHash");

  const valid = await bcrypt.compare(
    password,
    user ? user.passwordHash : DUMMY_HASH
  );

  if (!user || !valid) {
    return {
      error: "Invalid email or password",
      status: 401,
    };
  }

  if (user.isActive === false) {
    return {
      error: "Account deactivated. Please contact HR.",
      status: 403,
    };
  }

  return { user };
};

// Employee and Admin login
export const login = wrap(async (req, res) => {
  const { email, password } = req.body || {};

  const result = await validateCredentials(email, password);

  if (result.error) {
    return res.status(result.status).json({
      message: result.error,
    });
  }

  const { user } = result;

  // Team-level users without organisation reach (managers by default) use
  // the separate manager login (accessLevel.js), whatever their role name.
  if (usesManagerLogin(await getUserPermissionCodes(user._id))) {
    return res.status(403).json({
      message: "Please use the Manager Login portal.",
    });
  }

  const token = generateToken(user);

  return res.status(200).json({
    token,
   user: await publicUser(user),
  });
});

// Separate Manager login
export const managerLogin = wrap(async (req, res) => {
  const { email, password } = req.body || {};

  const result = await validateCredentials(email, password);

  if (result.error) {
    return res.status(result.status).json({
      message: result.error,
    });
  }

  const { user } = result;

  if (!usesManagerLogin(await getUserPermissionCodes(user._id))) {
    return res.status(403).json({
      message: "This login is only for manager accounts.",
    });
  }

  // Manager must have an Employee profile
  const employee = await Employee.findOne({
    user: user._id,
  });

  if (!employee) {
    return res.status(403).json({
      message: "Manager profile not found. Please contact HR.",
    });
  }

  const token = generateToken(user);

  return res.status(200).json({
    token,
    user: await publicUser(user),
  });
});

// Get currently logged-in user details
export const me = wrap(async (req, res) => {
  // Employee profile was already loaded by protect middleware
  const employee = req.employee;

  if (employee) {
    await employee.populate({
      path: "manager",
      populate: {
        path: "user",
        select: "name email",
      },
    });
  }

  return res.status(200).json({
    user: await publicUser(req.user),
    employee: employee || null,
  });
});

// --------------------------------------------------
// SET PASSWORD FROM AN INVITE (public; rate limited in app.js)
// GET  /auth/invite/:token   who the link is for
// POST /auth/invite/:token   { password }: sets it and uses up the link
// --------------------------------------------------

const findInvitedUser = async (token) => {
  if (!isInviteToken(token)) {
    throw Object.assign(new Error("This link is not valid. Ask HR for a new one."), { statusCode: 404 });
  }
  const user = await User.findOne({ inviteTokenHash: hashInviteToken(token) })
    .select("name email isActive mustSetPassword inviteExpiresAt")
    .lean();
  assertInviteUsable(user);
  return user;
};

export const inviteInfo = wrap(async (req, res) => {
  const user = await findInvitedUser(req.params.token);
  return res.json(invitePreview(user));
});

export const acceptInvite = wrap(async (req, res) => {
  const user = await findInvitedUser(req.params.token);
  const { password } = req.body || {};
  const problem = newPasswordError(password, user);
  if (problem) {
    return res.status(400).json({ message: problem, errors: { password: problem } });
  }

  // Only the holder of this exact, unused token can set it (one use).
  const updated = await User.findOneAndUpdate(
    { _id: user._id, inviteTokenHash: hashInviteToken(req.params.token), mustSetPassword: true },
    {
      $set: { passwordHash: await bcrypt.hash(password, 10), mustSetPassword: false, passwordChangedAt: new Date() },
      $unset: { inviteTokenHash: 1, inviteExpiresAt: 1 },
    }
  );
  if (!updated) {
    return res.status(410).json({ message: "This link has already been used. Ask HR for a new one." });
  }

  return res.json({
    message: "Password set. You can sign in now.",
    loginPath: loginPathFor(await getUserPermissionCodes(updated._id)),
  });
});
