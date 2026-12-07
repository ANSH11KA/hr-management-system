// Exit clearance. Pure: no database access.
//
// When an employee's notice starts, an ExitClearance opens with the
// company's checklist (Company.exitClearanceItems, edited in Settings; a
// company that never saved one uses DEFAULT_CLEARANCE_ITEMS) plus an
// automatic item: return of every DSC token the employee holds. Each
// manual item is cleared (or marked not applicable) by HR; the "manager"
// item also by the employee's reporting manager. The DSC item clears
// itself once no token is with the employee (custody: with_employee,
// return_pending, or an issue pending to them).
//
// The exit can be recorded only when every item is clear, unless HR
// overrides with a reason.

export const DEFAULT_CLEARANCE_ITEMS = Object.freeze([
  { key: "it", label: "IT: laptop, accounts and access", active: true },
  { key: "finance", label: "Finance: advances, dues and expenses", active: true },
  { key: "admin", label: "Admin: ID card, keys and company assets", active: true },
  { key: "manager", label: "Reporting manager: work handover", active: true },
  { key: "hr", label: "HR: documents and exit interview", active: true },
]);

// The automatic item.
export const DSC_ITEM_KEY = "dsc";
export const DSC_ITEM_LABEL = "Return of DSC tokens";

// The item a reporting manager may clear.
export const MANAGER_ITEM_KEY = "manager";

export const ITEM_STATUSES = ["Pending", "Cleared", "Not applicable"];
const DONE = new Set(["Cleared", "Not applicable"]);

export const MAX_CLEARANCE_ITEMS = 20;
const KEY = /^[a-z0-9_]{1,40}$/;
const MIN_OVERRIDE_REASON = 10;

const httpError = (statusCode, message, extra) => Object.assign(new Error(message), { statusCode, ...(extra || {}) });

// The company's checklist (or the defaults), as plain objects.
export const clearanceItemsOf = (company) =>
  (Array.isArray(company?.exitClearanceItems) && company.exitClearanceItems.length ? company.exitClearanceItems : DEFAULT_CLEARANCE_ITEMS).map(
    ({ key, label, active }) => ({ key, label, active: active !== false })
  );

const slug = (label) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "item";

// Settings input -> { errors, values }. input: [{ key?, label, active }].
// Like bank account purposes: existing keys are never removed (a row left
// out is kept, disabled), a new row gets a key from its label, and "dsc"
// is reserved for the automatic item.
export const normaliseClearanceItems = (input, current = DEFAULT_CLEARANCE_ITEMS) => {
  const errors = {};
  if (!Array.isArray(input)) return { errors: { exitClearanceItems: "Send the list of clearance items." }, values: null };
  if (input.length > MAX_CLEARANCE_ITEMS) errors.exitClearanceItems = `At most ${MAX_CLEARANCE_ITEMS} items.`;

  const known = new Map(current.map((item) => [item.key, item]));
  const used = new Set();
  const labels = new Set();
  const values = [];

  input.slice(0, MAX_CLEARANCE_ITEMS).forEach((raw = {}, index) => {
    const path = `exitClearanceItems.${index}.label`;
    const label = typeof raw.label === "string" ? raw.label.replace(/\s+/g, " ").trim() : "";
    if (!label) errors[path] = "Enter a name.";
    else if (label.length > 80) errors[path] = "Must not exceed 80 characters.";
    else if (labels.has(label.toLowerCase())) errors[path] = "This item is already in the list.";
    labels.add(label.toLowerCase());

    let key = typeof raw.key === "string" ? raw.key : "";
    if (key && (!KEY.test(key) || !known.has(key))) {
      errors[path] = "Unknown item. Reload the page.";
      return;
    }
    if (!key) {
      const base = slug(label) === DSC_ITEM_KEY ? "dsc_item" : slug(label);
      key = base;
      for (let n = 2; known.has(key) || used.has(key) || key === DSC_ITEM_KEY; n += 1) key = `${base}_${n}`.slice(0, 40);
    }
    if (used.has(key)) return;
    used.add(key);
    values.push({ key, label, active: raw.active !== false });
  });

  for (const item of current) {
    if (!used.has(item.key)) values.push({ key: item.key, label: item.label, active: false });
  }
  return { errors, values };
};

// Items of a new clearance: the company's active ones, then the DSC item.
export const newClearanceItems = (company) => [
  ...clearanceItemsOf(company)
    .filter((item) => item.active)
    .map(({ key, label }) => ({ key, label, automatic: false, status: "Pending" })),
  { key: DSC_ITEM_KEY, label: DSC_ITEM_LABEL, automatic: true, status: "Pending" },
];

// The clearance as shown and checked: the DSC item's status from the
// tokens still with the employee. Pure.
//   heldDscs: CompanyDsc records still with (or pending to) the employee
export const clearanceView = (clearance, heldDscs = []) => {
  if (!clearance) return null;
  const items = (clearance.items || []).map((item) =>
    item.key === DSC_ITEM_KEY && item.automatic
      ? { ...item, status: heldDscs.length ? "Pending" : "Cleared", heldDscs }
      : { ...item }
  );
  const pending = items.filter((item) => !DONE.has(item.status));
  return { ...clearance, items, complete: pending.length === 0, pending: pending.map((item) => item.label) };
};

// Throws when `user` can't set item `key` to `status`. Pure.
//   canManage: has employee.clearance.manage
//   isManager: is the employee's reporting manager
export const assertCanSetItem = ({ clearance, key, status, note = "", canManage, isManager }) => {
  if (!clearance || clearance.status !== "Open") throw httpError(404, "There is no open exit clearance for this employee.");
  const item = (clearance.items || []).find((entry) => entry.key === key);
  if (!item) throw httpError(404, "Clearance item not found.");
  if (item.automatic) throw httpError(400, "This item clears itself once every DSC token is returned and accepted.");
  if (!ITEM_STATUSES.includes(status)) throw httpError(400, "Choose Pending, Cleared or Not applicable.");
  if (!canManage && !(isManager && key === MANAGER_ITEM_KEY)) {
    throw httpError(403, "Only HR can clear this item; a reporting manager clears the handover.");
  }
  if (typeof note !== "string" || note.trim().length > 500) throw httpError(400, "The note must not exceed 500 characters.");
  if (status === "Not applicable" && note.trim().length < 3) throw httpError(400, "Say why the item doesn't apply.");
  return { item, note: note.trim() };
};

// Whether the exit may be recorded. Returns { override } (the reason
// when HR overrides, else "") or throws 409. Pure.
//   view: clearanceView(...) or null when none was started
//   overrideReason: from the exit request
export const assertClearedForExit = ({ view, overrideReason = "" }) => {
  const reason = typeof overrideReason === "string" ? overrideReason.trim() : "";
  if (view?.complete) return { override: "" };
  if (reason) {
    if (reason.length < MIN_OVERRIDE_REASON) {
      throw httpError(400, `Give the reason for skipping the clearance (at least ${MIN_OVERRIDE_REASON} characters).`, {
        fields: { clearanceOverride: "Give a reason of at least 10 characters." },
      });
    }
    if (reason.length > 1000) throw httpError(400, "The reason must not exceed 1000 characters.");
    return { override: reason };
  }
  if (!view) {
    throw httpError(409, "The exit clearance hasn't been started. Start it, or record the exit with a reason for skipping it.");
  }
  throw httpError(409, `The exit clearance isn't complete. Still pending: ${view.pending.join("; ")}.`);
};
