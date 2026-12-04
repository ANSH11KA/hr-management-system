import { hasPermission } from "../modules/users/services/permissionService.js";

// Check whether the authenticated user has a specific permission.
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

      const allowed = await hasPermission(
        req.user._id,
        permissionCode
      );

      if (!allowed) {
        return res.status(403).json({
          message: "Forbidden: insufficient permissions.",
          requiredPermission: permissionCode,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};