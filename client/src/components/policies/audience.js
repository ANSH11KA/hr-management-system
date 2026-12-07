import { useEffect, useState } from "react";

import { errMsg } from "../../api";
import { listCompanies } from "../../modules/organization/services/organizationService";
import { listDepartments } from "../../modules/organization/services/departmentService";
import { listLocations } from "../../modules/organization/services/locationService";

// Who a policy (or announcement) is for: companies, departments and
// locations. Nothing ticked means everyone; each list that has ticks must
// match (company AND department AND location).
export const EMPTY_AUDIENCE = { companies: [], departments: [], locations: [] };

const idOf = (value) => String(value?._id ?? value);

export const normaliseAudience = (audience = {}) => ({
  companies: (audience.companies || []).map(idOf),
  departments: [...(audience.departments || [])],
  locations: (audience.locations || []).map(idOf),
});

// Loads the three lists once (active ones; an already-chosen inactive one
// stays visible so it can be removed).
export function useAudienceOptions() {
  const [options, setOptions] = useState({ companies: [], departments: [], locations: [], error: "" });

  useEffect(() => {
    let alive = true;
    Promise.all([listCompanies("all"), listDepartments(), listLocations()])
      .then(([companyData, departments, locations]) => {
        if (!alive) return;
        const names = [...new Set((departments || []).filter((d) => d.isActive !== false).map((d) => d.name).filter(Boolean))].sort();
        setOptions({
          companies: (companyData?.companies || []).map((c) => ({ id: c._id, label: c.name, active: c.isActive !== false })),
          departments: names.map((name) => ({ id: name, label: name, active: true })),
          locations: (locations || []).map((l) => ({ id: l._id, label: l.name, active: l.isActive !== false })),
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
export const audienceSummary = (audience, options) => {
  const a = normaliseAudience(audience);
  if (!a.companies.length && !a.departments.length && !a.locations.length) return "Everyone";
  const label = (list, ids) => ids.map((id) => list.find((o) => String(o.id) === String(id))?.label || "Unknown").join(", ");
  return [a.companies.length && label(options.companies, a.companies), a.departments.length && a.departments.join(", "), a.locations.length && label(options.locations, a.locations)]
    .filter(Boolean)
    .join(" · ");
};
