import { useEffect, useMemo, useState } from "react";

import api from "../api";

// Requests made before leave types existed keep these names
// (server: leave/services/leaveTypeRules.js LEGACY_LEAVE_TYPES).
const LEGACY_LABELS = { Casual: "Casual (EL)", Earned: "Earned (EL)", Sick: "Sick (SL)", Unpaid: "Unpaid (LOP)" };

// Leave types from GET /leave-types. `label(value)` names a request's
// leave type (code or older name).
export function useLeaveTypes() {
  const [types, setTypes] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    api
      .get("/leave-types")
      .then(({ data }) => !ignore && setTypes(Array.isArray(data) ? data : []))
      .catch((err) => !ignore && setError(err));
    return () => {
      ignore = true;
    };
  }, []);

  return useMemo(() => {
    const byCode = new Map(types.map((type) => [type.code, type]));
    return {
      types,
      active: types.filter((type) => type.isActive !== false),
      error,
      label: (value) => byCode.get(value)?.name || LEGACY_LABELS[value] || value || "—",
    };
  }, [types, error]);
}
