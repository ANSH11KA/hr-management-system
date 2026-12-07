import { useEffect, useState } from "react";

import { errMsg } from "../../api";
import { listCompanies } from "../../modules/organization/services/organizationService";
import { listBusinessUnits } from "../../modules/organization/services/businessUnitService";
import { listDepartments } from "../../modules/organization/services/departmentService";
import { listLocations } from "../../modules/organization/services/locationService";

// Who a policy or announcement is for. Nothing ticked means everyone; each
// list that has ticks must match. Policies: companies, departments and
// locations; announcements also business units.
export const POLICY_AUDIENCE_KEYS = ["companies", "departments", "locations"];
export const ANNOUNCEMENT_AUDIENCE_KEYS = ["companies", "businessUnits", "departments", "locations"];
export const AUDIENCE_LABELS = { companies: "Companies", businessUnits: "Business units", departments: "Departments", locations: "Locations" };

export const EMPTY_AUDIENCE = { companies: [], departments: [], locations: [] };

const idOf = (value) => String(value?._id ?? value);

// Only the lists this kind of record has (the server refuses others).
export const normaliseAudience = (audience = {}, keys = POLICY_AUDIENCE_KEYS) =>
  Object.fromEntries(keys.map((key) => [key, key === "departments" ? [...(audience?.[key] || [])] : (audience?.[key] || []).map(idOf)]));

// Loads the lists once (an inactive one stays visible while chosen, so it
// can be removed).
export function useAudienceOptions() {
  const [options, setOptions] = useState({ companies: [], businessUnits: [], departments: [], locations: [], error: "" });

  useEffect(() => {
    let alive = true;
    Promise.all([listCompanies("all"), listBusinessUnits(), listDepartments(), listLocations()])
      .then(([companyData, businessUnits, departments, locations]) => {
        if (!alive) return;
        const names = [...new Set((departments || []).filter((d) => d.isActive !== false).map((d) => d.name).filter(Boolean))].sort();
        const entries = (list) => (list || []).map((x) => ({ id: x._id, label: x.name, active: x.isActive !== false }));
        setOptions({
          companies: entries(companyData?.companies),
          businessUnits: entries(businessUnits),
          departments: names.map((name) => ({ id: name, label: name, active: true })),
          locations: entries(locations),
          error: "",
        });
      })
      .catch((err) => alive && setOptions((prev) => ({ ...prev, error: errMsg(err) })));
    return () => {
      alive = false;
    };
  }, []);

  return options;
}

// "Everyone" or e.g. "Acme · Sales, Ops · Pune".
export const audienceSummary = (audience, options, keys = ANNOUNCEMENT_AUDIENCE_KEYS) => {
  const a = normaliseAudience(audience, keys);
  const parts = keys
    .filter((key) => a[key].length)
    .map((key) => (key === "departments" ? a[key].join(", ") : a[key].map((id) => options[key]?.find((o) => String(o.id) === String(id))?.label || "Unknown").join(", ")));
  return parts.length ? parts.join(" · ") : "Everyone";
};
