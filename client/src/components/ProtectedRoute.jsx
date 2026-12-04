
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";

export default function ProtectedRoute({ role, permission, permissions }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <p className="text-sm text-slate-500">
          Checking permissions...
        </p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Support both legacy role and multiple assigned roles.
  const assignedRoles = [
    ...(Array.isArray(user.roles) ? user.roles : []),
    user.role,
  ].filter(Boolean);

  if (role) {
    const allowedRoles = Array.isArray(role) ? role : [role];

    if (!allowedRoles.some((item) => assignedRoles.includes(item))) {
      return <Navigate to="/" replace />;
    }
  }

  // Support one permission or a list of required permissions.
  const userPermissions = Array.isArray(user.permissions)
    ? user.permissions
    : [];

  if (permission && !userPermissions.includes(permission)) {
    return <Navigate to="/" replace />;
  }

  if (
    Array.isArray(permissions) &&
    permissions.length > 0 &&
    !permissions.some((item) => userPermissions.includes(item))
  ) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
