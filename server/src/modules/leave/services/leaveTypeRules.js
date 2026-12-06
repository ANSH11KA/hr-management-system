// Leave types (docs/LEAVE_POLICY.md). Pure: no database access.
//
// LeaveType documents are configurable by HR; DEFAULT_LEAVE_TYPES is what
// ensureDefaultLeaveTypes() inserts when a code is missing (it never
// overwrites HR's edits).
//
//   paid            days come out of the balance; days beyond it become LOP
//   accrual.kind    "monthly"  +monthlyDays on the 1st of every month;
//                              a joiner on/before joiningCutoffDay gets the
//                              joining month's credit, else from next month
//                   "comp_off" earned by working on a weekly off or holiday
//                              (halfDayWorth / fullDayWorth)
//                   "none"
//   carryForward    maxDays null = unlimited (no lapse job exists yet, so
//                   only unlimited is in effect)
//   expiresAfterDays null = never (no expiry job exists yet)
//   allowNegative   paid days may exceed the balance instead of becoming LOP
//   maxDaysPerRequest null = no limit (the whole balance can be taken)

export const LEAVE_TYPE_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,9}$/;

export const ACCRUAL_KINDS = Object.freeze(["none", "monthly", "comp_off"]);

const type = (fields) =>
  Object.freeze({
    description: "",
    accrual: Object.freeze({ kind: "none", monthlyDays: 0, joiningCutoffDay: 15, halfDayWorth: 0.5, fullDayWorth: 1 }),
    carryForward: Object.freeze({ enabled: true, maxDays: null }),
    expiresAfterDays: null,
    allowNegative: false,
    maxDaysPerRequest: null,
    includeProbation: true,
    isActive: true,
    ...fields,
  });

export const DEFAULT_LEAVE_TYPES = Object.freeze([
  type({
    code: "EL",
    name: "Earned leave",
    description: "1 day on the 1st of every month. Unlimited carry forward.",
    paid: true,
    accrual: Object.freeze({ kind: "monthly", monthlyDays: 1, joiningCutoffDay: 15, halfDayWorth: 0.5, fullDayWorth: 1 }),
    sortOrder: 1,
  }),
  type({
    code: "CL",
    name: "Comp-off",
    description: "Earned by working on a weekly off or holiday: half day 0.5, full day 1. Never expires.",
    paid: true,
    accrual: Object.freeze({ kind: "comp_off", monthlyDays: 0, joiningCutoffDay: 15, halfDayWorth: 0.5, fullDayWorth: 1 }),
    sortOrder: 2,
  }),
  type({ code: "SL", name: "Sick leave", description: "Unpaid: always loss of pay.", paid: false, sortOrder: 3 }),
  type({ code: "LOP", name: "Unpaid leave (LOP)", description: "Loss of pay.", paid: false, sortOrder: 4 }),
]);

export const DEFAULT_LEAVE_TYPE_CODES = Object.freeze(DEFAULT_LEAVE_TYPES.map((item) => item.code));

// Leave requests and ledger entries made before leave types existed.
// "Casual" drew from the same single earned balance as "Earned", so both
// map to EL. Ledger entries without a leaveType belong to that balance.
export const LEGACY_LEAVE_TYPES = Object.freeze({ Earned: "EL", Casual: "EL", Sick: "SL", Unpaid: "LOP" });
export const LEGACY_LEDGER_TYPE = "EL";

// The leave type code of a LeaveRequest.leaveType or a ledger entry's leaveType.
export const typeCodeOf = (value) => {
  if (value === null || value === undefined || value === "") return LEGACY_LEDGER_TYPE;
  return LEGACY_LEAVE_TYPES[value] || String(value);
};

export const isLegacyLeaveTypeName = (value) => Object.hasOwn(LEGACY_LEAVE_TYPES, value);

// Defaults for codes that have no document, merged with the documents.
// types: LeaveType documents (lean). Returns a Map(code -> type), ordered.
export const mergeWithDefaults = (types = []) => {
  const byCode = new Map(DEFAULT_LEAVE_TYPES.map((item) => [item.code, item]));
  for (const item of types) byCode.set(item.code, item);
  return new Map([...byCode].sort(([, a], [, b]) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99) || a.code.localeCompare(b.code)));
};

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

// HR edits to a leave type. The code can't change. Pure. Throws 400 with
// per-field messages. Returns the $set object.
export const validateLeaveTypeUpdate = (body = {}) => {
  const errors = {};
  const set = {};
  const has = (key) => body[key] !== undefined;
  const bool = (key, path = key) => {
    if (!has(key)) return;
    if (typeof body[key] !== "boolean") errors[key] = "Must be true or false.";
    else set[path] = body[key];
  };
  const number = (value, key, path, { min, max, nullable = false, step = null }) => {
    if (value === undefined) return;
    if (value === null || value === "") {
      if (nullable) set[path] = null;
      else errors[key] = "Required.";
      return;
    }
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max || (step && Math.round(n / step) * step !== n)) {
      errors[key] = `Must be a number from ${min} to ${max}${step ? ` in steps of ${step}` : ""}.`;
    } else set[path] = n;
  };

  if (has("name")) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) errors.name = "Enter the name.";
    else if (name.length > 60) errors.name = "Name must not exceed 60 characters.";
    else set.name = name;
  }
  if (has("description")) {
    const description = typeof body.description === "string" ? body.description.trim() : "";
    if (description.length > 300) errors.description = "Description must not exceed 300 characters.";
    else set.description = description;
  }
  bool("paid");
  bool("allowNegative");
  bool("includeProbation");
  bool("isActive");

  const accrual = body.accrual;
  if (accrual !== undefined) {
    if (!accrual || typeof accrual !== "object") errors.accrual = "Invalid accrual.";
    else {
      if (accrual.kind !== undefined) {
        if (!ACCRUAL_KINDS.includes(accrual.kind)) errors["accrual.kind"] = `Must be one of ${ACCRUAL_KINDS.join(", ")}.`;
        else set["accrual.kind"] = accrual.kind;
      }
      number(accrual.monthlyDays, "accrual.monthlyDays", "accrual.monthlyDays", { min: 0, max: 5, step: 0.5 });
      number(accrual.joiningCutoffDay, "accrual.joiningCutoffDay", "accrual.joiningCutoffDay", { min: 1, max: 31, step: 1 });
      number(accrual.halfDayWorth, "accrual.halfDayWorth", "accrual.halfDayWorth", { min: 0, max: 1, step: 0.5 });
      number(accrual.fullDayWorth, "accrual.fullDayWorth", "accrual.fullDayWorth", { min: 0, max: 2, step: 0.5 });
    }
  }
  if (body.carryForward !== undefined) {
    const carry = body.carryForward;
    if (!carry || typeof carry !== "object") errors.carryForward = "Invalid carry forward.";
    else {
      if (carry.enabled !== undefined) {
        if (typeof carry.enabled !== "boolean") errors["carryForward.enabled"] = "Must be true or false.";
        else set["carryForward.enabled"] = carry.enabled;
      }
      number(carry.maxDays, "carryForward.maxDays", "carryForward.maxDays", { min: 0, max: 365, nullable: true, step: 0.5 });
    }
  }
  number(body.expiresAfterDays, "expiresAfterDays", "expiresAfterDays", { min: 1, max: 3650, nullable: true, step: 1 });
  number(body.maxDaysPerRequest, "maxDaysPerRequest", "maxDaysPerRequest", { min: 0.5, max: 365, nullable: true, step: 0.5 });

  if (Object.keys(errors).length) {
    const messages = Object.values(errors);
    throw httpError(400, messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields.`, errors);
  }
  if (!Object.keys(set).length) throw httpError(400, "Nothing to update.");
  return set;
};
