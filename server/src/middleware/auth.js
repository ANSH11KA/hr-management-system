
import jwt from "jsonwebtoken";
import User from "../modules/users/models/User.js";
import Employee from "../modules/employees/models/Employee.js";
import { getUserPermissionCodes } from "../modules/users/services/permissionService.js";
import { profileStep } from "../shared/utils/dbProfiler.js";


// A token signed before the password was last set (reset script, invite)
// no longer counts. iat is in whole seconds; a token from the same second
// as the change is still accepted.
export const issuedBeforePasswordChange = (decoded, user) => {
  const changedAt = user?.passwordChangedAt ? new Date(user.passwordChangedAt).getTime() : NaN;
  if (!Number.isFinite(changedAt)) return false;
  return !Number.isFinite(decoded?.iat) || decoded.iat < Math.floor(changedAt / 1000);
};

// Authenticate user using JWT
export const protect = async (req, res, next) => {
  try {
    const header = req.headers.authorization;

    if (!header || !header.startsWith("Bearer ")) {
      return res.status(401).json({
        message: "Not authenticated. Token is required.",
      });
    }

    const token = header.slice(7).trim();

    if (!token) {
      return res.status(401).json({
        message: "Authentication token is missing.",
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        message: "Authentication configuration error.",
      });
    }

    let decoded;

    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      return res.status(401).json({
        message: "Invalid or expired token.",
      });
    }

    // Ensure token contains a valid user ID
    if (!decoded || typeof decoded !== "object" || !decoded.id) {
      return res.status(401).json({
        message: "Invalid authentication token.",
      });
    }

    // The user and the linked employee profile, in parallel (one round
    // trip fewer). The employee is used only if the user is valid.
    // Sensitive employee fields remain excluded by the Employee schema.
    const [user, employee] = await profileStep("auth", () =>
      Promise.all([
        User.findById(decoded.id).populate({
          path: "roles",
          select: "code isActive",
        }),
        Employee.findOne({ user: decoded.id }),
      ])
    );

    if (!user || user.isActive === false) {
      return res.status(401).json({
        message: "Account inactive or not found.",
      });
    }

    if (issuedBeforePasswordChange(decoded, user)) {
      return res.status(401).json({
        message: "Your sign-in details were changed. Please sign in again.",
      });
    }

    req.user = user;
    req.employee = employee;

    next();
  } catch (error) {
    next(error);
  }
};

// Role-based authorization
export const authorize = (...allowedRoles) => {
  // Named after its roles for the route table (test/routeTable.test.js).
  return Object.defineProperty((req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    const userRoles = new Set([
      req.user.role,
      ...(req.user.roles || [])
        .filter((role) => role && role.isActive !== false)
        .map((role) => role.code),
    ]);

    const hasAccess = allowedRoles.some((role) =>
      userRoles.has(role)
    );

    if (!hasAccess) {
      return res.status(403).json({
        message: "Forbidden: insufficient permissions.",
      });
    }

    next();
  }, "name", { value: `authorize(${allowedRoles.join(", ")})` });
};

// Require employee profile
export const requireEmployeeProfile = (req, res, next) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found. Please contact HR.",
    });
  }

  next();
};
