import { getUserPermissionCodes } from "../modules/users/services/permissionService.js";
import { profileStep } from "../shared/utils/dbProfiler.js";

// Check whether the authenticated user has a specific permission. Like
// requireAnyPermission it sets req.permissions (the user's codes), so a
// handler behind it alone still sees its scope (before, it saw none and
// fell back to "own").
export const requirePermission = (permissionCode) => {
  return async (req, res, next) => {
    try {
      if (!req.user?._id) {
        return res.status(401).json({
          message: "Authentication required.",
        });
      }

      if (!permissionCode || typeof permissionCode !== "string") {
        return res.status(500).json({
          message: "Permission configuration error.",
        });
      }

      const codes = await profileStep("permission", () =>
        // req.user was reloaded by protect for this request.
        getUserPermissionCodes(req.user._id, { user: req.user })
      );

      if (!codes.includes(permissionCode)) {
        return res.status(403).json({
          message: "Forbidden: insufficient permissions.",
          requiredPermission: permissionCode,
        });
      }

      req.permissions = codes;
      next();
    } catch (error) {
      next(error);
    }
  };
};

// Allow the request when the user has at least one of the codes. Sets
// req.permissions (the user's codes) for scope decisions in the handler.
export const requireAnyPermission = (...permissionCodes) => {
  if (!permissionCodes.length || permissionCodes.some((code) => !code || typeof code !== "string")) {
    throw new Error("requireAnyPermission needs permission codes.");
  }

  return async (req, res, next) => {
    try {
      if (!req.user?._id) {
        return res.status(401).json({
          message: "Authentication required.",
        });
      }

      const codes = await profileStep("permission", () =>
        getUserPermissionCodes(req.user._id, { user: req.user })
      );

      if (!permissionCodes.some((code) => codes.includes(code))) {
        return res.status(403).json({
          message: "Forbidden: insufficient permissions.",
          requiredPermission: permissionCodes.join(" or "),
        });
      }

      req.permissions = codes;
      next();
    } catch (error) {
      next(error);
    }
  };
};
