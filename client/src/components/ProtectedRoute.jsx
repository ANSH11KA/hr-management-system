import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { can, canAny } from "../utils/access";

// Signed in, and (when given) holding the permission, or one of the
// permissions. Pages are guarded by permissions only, the same codes the
// server checks; never by a role name.
export default function ProtectedRoute({ permission, permissions }) {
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

  if (permission && !can(user, permission)) {
    return <Navigate to="/" replace />;
  }

  if (Array.isArray(permissions) && permissions.length > 0 && !canAny(user, permissions)) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
