import { useEffect, useState } from "react";

import api from "../../api";
import { canAny } from "../../utils/access";

// Who may see the file storage numbers (same as GET /storage/usage).
export const STORAGE_USAGE_PERMISSIONS = Object.freeze(["user.access.manage", "employee.create", "organization.company.manage"]);

export const canSeeStorage = (user) => canAny(user, STORAGE_USAGE_PERMISSIONS);

// { driver, files, usedBytes, budgetBytes, percent, level, text, warnPercent } or null.
export function useStorageUsage(user, { refreshKey } = {}) {
  const allowed = canSeeStorage(user);
  const [usage, setUsage] = useState(null);

  useEffect(() => {
    if (!allowed) return undefined;
    let cancelled = false;
    api.get("/storage/usage")
      .then(({ data }) => !cancelled && setUsage(data))
      .catch(() => !cancelled && setUsage(null));
    return () => {
      cancelled = true;
    };
  }, [allowed, refreshKey]);

  return allowed ? usage : null;
}

export const storageWhere = (driver) =>
  driver === "database" ? "Kept in the app's database, with every database backup." : "Kept on this server's own disk (development).";
