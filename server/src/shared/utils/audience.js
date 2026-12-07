// Who a policy or announcement is for. Pure.
//
// audience: { companies, businessUnits, departments, locations }. Empty
// lists mean everyone; each non-empty list must match (company AND business
// unit AND department AND location). Departments are names (Employee.department);
// the others are ids.
import { objectId, text } from "../validation/inputs.js";

export const AUDIENCE_KEYS = Object.freeze(["companies", "businessUnits", "departments", "locations"]);
const EMPLOYEE_FIELD = { companies: "company", businessUnits: "businessUnitId", locations: "locationId" };

const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });
const idOf = (value) => String(value?._id ?? value ?? "");
const lower = (value) => String(value || "").trim().toLowerCase();

export const isEveryone = (audience = {}) => AUDIENCE_KEYS.every((key) => !(audience?.[key] || []).length);

// employee: { company, businessUnitId, department, locationId }, or null
// for a user without an employee record (who sees only "everyone").
export const audienceIncludes = (audience = {}, employee = null) => {
  if (isEveryone(audience)) return true;
  if (!employee) return false;
  for (const key of ["companies", "businessUnits", "locations"]) {
    const ids = (audience?.[key] || []).map(idOf);
    if (ids.length && !ids.includes(idOf(employee[EMPLOYEE_FIELD[key]]))) return false;
  }
  const departments = (audience?.departments || []).map(lower).filter(Boolean);
  if (departments.length && !departments.includes(lower(employee.department))) return false;
  return true;
};

// Cleans an audience sent by a client (an object or, from a multipart form,
// JSON text). keys: which lists this kind of record has.
export const parseAudience = (raw, { keys = AUDIENCE_KEYS } = {}) => {
  if (raw === undefined) return undefined;
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      throw fail("Audience must be valid JSON.");
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail(`Audience must be { ${keys.join(", ")} }.`);
  const unknown = Object.keys(value).filter((key) => !keys.includes(key));
  if (unknown.length) throw fail(`Audience can't have: ${unknown.join(", ")}.`);
  const out = {};
  for (const key of keys) {
    const items = value[key] ?? [];
    if (!Array.isArray(items)) throw fail(`Audience ${key} must be a list.`);
    out[key] =
      key === "departments"
        ? [...new Set(items.map((d) => text(d, { label: "Audience department", max: 100, required: true })))]
        : [...new Set(items.map((id) => objectId(id, { label: `Audience ${key}`, required: true })))];
  }
  return out;
};
