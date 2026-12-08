import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import CompanyDsc from "../models/CompanyDsc.js";
import Company from "../models/Company.js";
import Employee from "../../employees/models/Employee.js";
import User from "../../users/models/User.js";
import { notify } from "../../notifications/services/notify.js";
import { DSC_PORTALS, DSC_SECRET_FIELDS, DSC_TYPES, MAX_CUSTOM_DSC_PORTALS } from "../utils/companyProfileConstants.js";
import { decryptDscSecret, encryptDscSecret } from "../../../shared/utils/dscSecret.js";
import { checkAs } from "../../../shared/validation/fieldRules.js";
import { isValidDateStr } from "../../../shared/utils/time.js";
import { writeAudit } from "./companyAuditService.js";
import { logger } from "../../../shared/utils/logger.js";

// DSCs of the signatories (06 Signatories & DSC):
//   - rules for the rows the section saves (normaliseDsc, normaliseDscPortals)
//   - custody: HR issues a token from the box to an employee, who accepts
//     it; the employee returns it and HR accepts the return
//     (custodyTransition), with a log, notifications both ways and "My DSCs"
//   - secrets: encrypted with DSC_SECRET_KEY, never listed; revealing one
//     needs dsc.secret.read (route), the user's password, and is audited.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const isId = (value) => mongoose.Types.ObjectId.isValid(String(value ?? "")) && String(value).length === 24;
const text = (value, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const same = (a, b) => Boolean(a) && Boolean(b) && String(a) === String(b);

export const SECRET_LABELS = Object.freeze({ tokenPassword: "Token password", ekycPin: "E-KYC PIN", downloadKey: "Download key" });
const encryptedKey = (field) => `${field}Encrypted`;

// --------------------------------------------------
// Portals: built-in, plus the company's own names
// --------------------------------------------------

export const BUILT_IN_DSC_PORTALS = Object.freeze({ mca: "MCA", income_tax: "Income Tax", gst: "GST", epfo: "EPFO" });

export const dscPortalOptionsOf = (company) => [
  ...DSC_PORTALS.map((key) => ({ key, label: BUILT_IN_DSC_PORTALS[key] || key, builtIn: true })),
  ...(Array.isArray(company?.dscPortalOptions) ? company.dscPortalOptions : []).map(({ key, label }) => ({ key, label, builtIn: false })),
];

const slug = (label) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30) || "portal";

// The company's own portal names, from the section's input
// [{ key?, label }]. Keys never change; a name a DSC still uses can be
// renamed but not removed. -> { errors, values }
export const normaliseDscPortals = (input, current = [], inUse = new Set()) => {
  const errors = {};
  if (!Array.isArray(input)) return { errors: {}, values: current };
  if (input.length > MAX_CUSTOM_DSC_PORTALS) errors.dscPortalOptions = `At most ${MAX_CUSTOM_DSC_PORTALS} portals of your own.`;

  const known = new Map(current.map((item) => [item.key, item]));
  const builtInLabels = new Set(Object.values(BUILT_IN_DSC_PORTALS).map((label) => label.toLowerCase()));
  const labels = new Set();
  const used = new Set();
  const values = [];

  input.slice(0, MAX_CUSTOM_DSC_PORTALS).forEach((raw = {}, index) => {
    const path = `dscPortalOptions.${index}.label`;
    const label = text(raw.label, 60).replace(/\s+/g, " ");
    if (!label) errors[path] = "Enter the portal's name.";
    else if (label.length > 40) errors[path] = "Must not exceed 40 characters.";
    else if (builtInLabels.has(label.toLowerCase()) || labels.has(label.toLowerCase())) errors[path] = "This portal is already in the list.";
    else if (checkAs("orgName", label, "Portal name")) errors[path] = checkAs("orgName", label, "Portal name");
    labels.add(label.toLowerCase());

    let key = typeof raw.key === "string" ? raw.key : "";
    if (key && !known.has(key)) {
      errors[path] = "Unknown portal. Reload the page.";
      return;
    }
    if (!key) {
      const base = `custom_${slug(label)}`;
      key = base;
      for (let n = 2; known.has(key) || used.has(key); n += 1) key = `${base}_${n}`;
    }
    if (used.has(key)) return;
    used.add(key);
    values.push({ key, label });
  });

  for (const item of current) {
    if (!used.has(item.key) && inUse.has(item.key)) {
      errors.dscPortalOptions = `"${item.label}" is still selected on a DSC: remove it there first.`;
      values.push(item);
    }
  }
  return { errors, values };
};

// --------------------------------------------------
// One DSC row of the section
// --------------------------------------------------

const SLOT = /^[A-Za-z0-9][A-Za-z0-9 /._-]{0,19}$/;

// raw: { _id?, type, certificateNo, issuedOn, validTill, slotNo, portals,
//        tokenPassword?, ekycPin?, downloadKey? }  (a blank secret keeps the
//        stored one; secrets are only cleared through their own actions)
// -> { row, errors } (errors keyed by field)
export const normaliseDsc = (raw = {}, { portalKeys = new Set(DSC_PORTALS) } = {}) => {
  const errors = {};
  const row = { _id: raw._id || undefined };

  row.type = typeof raw.type === "string" ? raw.type : "";
  if (!row.type) errors.type = "Select the DSC type.";
  else if (!DSC_TYPES.includes(row.type)) errors.type = "Select a valid DSC type.";

  row.certificateNo = text(raw.certificateNo, 60).toUpperCase();
  const certificate = checkAs("docNumber", row.certificateNo, "Certificate no.");
  if (certificate) errors.certificateNo = certificate;

  for (const field of ["issuedOn", "validTill"]) {
    row[field] = text(raw[field], 10);
    if (row[field] && !isValidDateStr(row[field])) errors[field] = "Enter a valid date.";
  }
  if (!errors.validTill && row.issuedOn && row.validTill && row.validTill <= row.issuedOn) {
    errors.validTill = "Valid till must be after the issue date.";
  }

  row.slotNo = text(raw.slotNo, 40).toUpperCase();
  if (!row.slotNo) errors.slotNo = "Enter the DSC box slot no.";
  else if (!SLOT.test(row.slotNo)) errors.slotNo = "Use up to 20 letters, digits, spaces or / . _ -";

  row.portals = Array.isArray(raw.portals) ? [...new Set(raw.portals.map(String))] : [];
  if (row.portals.some((key) => !portalKeys.has(key))) errors.portals = "Select portals from the list.";

  // Secrets: a value sets it, blank keeps what's stored.
  row.secrets = {};
  for (const field of DSC_SECRET_FIELDS) {
    const value = typeof raw[field] === "string" ? raw[field] : "";
    if (!value) continue;
    if (value.length > 200) errors[field] = "Must not exceed 200 characters.";
    else row.secrets[field] = value;
  }
  return { row, errors };
};

// The older single DSC kept on a signatory (dsc* fields), as a row to
// carry over, or null.
export const legacyDscOf = (signatory) =>
  signatory && (signatory.dscType || signatory.dscCertificateNo || signatory.dscIssuedOn || signatory.dscValidTill)
    ? {
        legacy: true,
        type: signatory.dscType || "",
        certificateNo: signatory.dscCertificateNo || "",
        issuedOn: signatory.dscIssuedOn || "",
        validTill: signatory.dscValidTill || "",
        slotNo: "",
        portals: signatory.dscPortals || [],
        hasTokenPassword: false,
        hasEkycPin: false,
        hasDownloadKey: false,
        custody: { status: "in_box", holder: null, pendingTo: null, since: null },
        custodyLog: [],
      }
    : null;

// --------------------------------------------------
// What the client sees (never a secret)
// --------------------------------------------------

const nameOfEmployee = (employee) =>
  employee
    ? [employee.personal?.firstName, employee.personal?.lastName].filter(Boolean).join(" ") || employee.employeeId || "Employee"
    : "";

const publicEmployee = (employee) =>
  employee && typeof employee === "object" && employee._id ? { _id: employee._id, name: nameOfEmployee(employee), employeeId: employee.employeeId || "" } : employee || null;

export const publicDsc = (dsc) => ({
  _id: dsc._id,
  signatory: dsc.signatory,
  type: dsc.type,
  certificateNo: dsc.certificateNo,
  issuedOn: dsc.issuedOn,
  validTill: dsc.validTill,
  slotNo: dsc.slotNo,
  portals: dsc.portals || [],
  hasTokenPassword: Boolean(dsc.tokenPasswordEncrypted),
  hasEkycPin: Boolean(dsc.ekycPinEncrypted),
  hasDownloadKey: Boolean(dsc.downloadKeyEncrypted),
  downloadKeyClearedAt: dsc.downloadKeyClearedAt || null,
  custody: {
    status: dsc.custody?.status || "in_box",
    holder: publicEmployee(dsc.custody?.holder),
    pendingTo: publicEmployee(dsc.custody?.pendingTo),
    since: dsc.custody?.since || null,
  },
  custodyLog: (dsc.custodyLog || []).map((entry) => ({
    action: entry.action,
    at: entry.at,
    by: entry.by && typeof entry.by === "object" && entry.by.name !== undefined ? { _id: entry.by._id, name: entry.by.name } : entry.by,
    acceptedBy:
      entry.acceptedBy && typeof entry.acceptedBy === "object" && entry.acceptedBy.name !== undefined
        ? { _id: entry.acceptedBy._id, name: entry.acceptedBy.name }
        : entry.acceptedBy,
    slotNo: entry.slotNo,
    from: entry.from,
    to: entry.to,
    note: entry.note,
  })),
});

const EMPLOYEE_FIELDS = "employeeId personal.firstName personal.lastName user";

const populateDsc = (query) =>
  query
    .populate("custody.holder", EMPLOYEE_FIELDS)
    .populate("custody.pendingTo", EMPLOYEE_FIELDS)
    .populate("custodyLog.by", "name")
    .populate("custodyLog.acceptedBy", "name");

// signatoryId -> [public DSC], oldest first.
export const listDscsBySignatory = async (companyId) => {
  const dscs = await populateDsc(CompanyDsc.find({ company: companyId }).sort({ createdAt: 1 })).lean();
  const bySignatory = new Map();
  for (const dsc of dscs) {
    const key = String(dsc.signatory);
    if (!bySignatory.has(key)) bySignatory.set(key, []);
    bySignatory.get(key).push(publicDsc(dsc));
  }
  return bySignatory;
};

// --------------------------------------------------
// Saving the section's DSC rows
// --------------------------------------------------

const DSC_AUDIT_FIELDS = ["type", "certificateNo", "issuedOn", "validTill", "slotNo", "portals"];

// Checks before anything is written. rowsBySignatory: [{ signatoryId|null,
// dscs: [{ row, path }] }]; deletedSignatoryIds: signatories being removed.
// -> errors keyed by the form's paths.
export const checkDscChanges = async (companyId, rowsBySignatory, deletedSignatoryIds = []) => {
  const errors = {};
  const existing = await CompanyDsc.find({ company: companyId }).select("signatory slotNo certificateNo custody.status").lean();
  const byId = new Map(existing.map((dsc) => [String(dsc._id), dsc]));
  const kept = new Set();

  // Slot numbers: unique per company.
  const slots = new Map();
  for (const { dscs } of rowsBySignatory) {
    for (const { row, path } of dscs) {
      if (row._id) {
        const current = byId.get(String(row._id));
        if (!isId(row._id) || !current) errors[`${path}.slotNo`] = "This DSC no longer exists. Reload and try again.";
        else kept.add(String(row._id));
      }
      if (row.slotNo) {
        const key = row.slotNo.toUpperCase();
        if (slots.has(key)) errors[`${path}.slotNo`] = "Another DSC is in this slot.";
        slots.set(key, path);
      }
    }
  }

  // A DSC removed (or whose signatory is removed) must be back in the box.
  const deleted = new Set(deletedSignatoryIds.map(String));
  for (const dsc of existing) {
    const removed = !kept.has(String(dsc._id));
    if (removed && dsc.custody?.status && dsc.custody.status !== "in_box") {
      const where = deleted.has(String(dsc.signatory)) ? "signatories" : "dscs";
      errors[where] = `The DSC in slot ${dsc.slotNo} is out of the box (${dsc.custody.status.replace("_", " ")}). Get it back before removing it.`;
    }
  }
  return errors;
};

// Writes the DSC rows after the signatories were saved. Returns audit entries.
//   rowsBySignatory: [{ signatoryId, signatoryName, dscs: [{ row }] }]
export const syncDscs = async (companyId, rowsBySignatory, userId) => {
  const existing = await CompanyDsc.find({ company: companyId }).lean();
  const byId = new Map(existing.map((dsc) => [String(dsc._id), dsc]));
  const keep = new Set();
  const audit = [];
  const label = (dsc, name) => `${name || "Signatory"} · slot ${dsc.slotNo}`;

  // Removed first, so a slot can move to another DSC in the same save.
  const allRows = rowsBySignatory.flatMap((group) => group.dscs.map((item) => ({ ...item, group })));
  for (const { row } of allRows) if (row._id) keep.add(String(row._id));
  const removed = existing.filter((dsc) => !keep.has(String(dsc._id)));
  if (removed.length) {
    await CompanyDsc.deleteMany({ company: companyId, _id: { $in: removed.map((dsc) => dsc._id) }, "custody.status": "in_box" });
    for (const dsc of removed) {
      audit.push({ entity: "dsc", entityId: dsc._id, entityLabel: label(dsc, ""), action: "delete", field: "slotNo", oldValue: dsc.slotNo, newValue: "" });
    }
  }

  // Slots are unique: park updated rows on temporary slots first so two
  // DSCs can swap slots in one save.
  const updates = allRows.filter(({ row }) => row._id && byId.has(String(row._id)));
  if (updates.length) {
    await CompanyDsc.bulkWrite(
      updates.map(({ row }) => ({ updateOne: { filter: { _id: row._id, company: companyId }, update: { $set: { slotNo: `~${row._id}` } } } }))
    );
  }

  for (const { row, group } of allRows) {
    const fields = {
      signatory: group.signatoryId,
      type: row.type,
      certificateNo: row.certificateNo,
      issuedOn: row.issuedOn,
      validTill: row.validTill,
      slotNo: row.slotNo,
      portals: row.portals,
      updatedBy: userId,
    };
    for (const [field, value] of Object.entries(row.secrets || {})) fields[encryptedKey(field)] = encryptDscSecret(value);
    // A new download key starts a new download.
    if (row.secrets?.downloadKey) Object.assign(fields, { downloadKeyClearedAt: null, downloadKeyClearedBy: null });

    if (row._id && byId.has(String(row._id))) {
      const before = byId.get(String(row._id));
      await CompanyDsc.updateOne({ _id: row._id, company: companyId }, { $set: fields }, { runValidators: true });
      for (const field of DSC_AUDIT_FIELDS) {
        const oldValue = Array.isArray(before[field]) ? before[field].join(", ") : String(before[field] ?? "");
        const newValue = Array.isArray(fields[field]) ? fields[field].join(", ") : String(fields[field] ?? "");
        if (oldValue !== newValue) audit.push({ entity: "dsc", entityId: before._id, entityLabel: label(fields, group.signatoryName), action: "update", field, oldValue, newValue });
      }
      for (const field of Object.keys(row.secrets || {})) {
        audit.push({ entity: "dsc", entityId: before._id, entityLabel: label(fields, group.signatoryName), action: "update", field, oldValue: before[encryptedKey(field)] ? "(set)" : "", newValue: "(changed)" });
      }
    } else {
      const [created] = await CompanyDsc.insertMany([
        { ...fields, company: companyId, createdBy: userId, custody: { status: "in_box", since: new Date() } },
      ]);
      for (const field of DSC_AUDIT_FIELDS) {
        const value = Array.isArray(fields[field]) ? fields[field].join(", ") : String(fields[field] ?? "");
        if (value) audit.push({ entity: "dsc", entityId: created._id, entityLabel: label(fields, group.signatoryName), action: "create", field, oldValue: "", newValue: value });
      }
      for (const field of Object.keys(row.secrets || {})) {
        audit.push({ entity: "dsc", entityId: created._id, entityLabel: label(fields, group.signatoryName), action: "create", field, oldValue: "", newValue: "(set)" });
      }
    }
  }
  return audit;
};

// --------------------------------------------------
// Secrets: reveal and clear
// --------------------------------------------------

const findDscOr404 = async (companyId, dscId) => {
  if (!isId(dscId)) throw httpError(400, "Invalid DSC ID.");
  const dsc = await CompanyDsc.findOne({ _id: dscId, company: companyId });
  if (!dsc) throw httpError(404, "DSC not found.");
  return dsc;
};

// The secret, after checking the user's own HRMS password. The route
// requires dsc.secret.read. Every reveal is audited, including a wrong
// password.
export const revealDscSecret = async (companyId, dscId, { field, password } = {}, user) => {
  if (!DSC_SECRET_FIELDS.includes(field)) throw httpError(400, "Choose which secret to show.");
  if (typeof password !== "string" || !password) throw httpError(400, "Enter your HRMS password.");
  const dsc = await findDscOr404(companyId, dscId);

  const account = await User.findById(user._id).select("+passwordHash").lean();
  const ok = Boolean(account?.passwordHash) && (await bcrypt.compare(password, account.passwordHash));
  const entry = { entity: "dsc", entityId: dsc._id, entityLabel: `Slot ${dsc.slotNo}`, field };
  if (!ok) {
    await writeAudit(companyId, user._id, [{ ...entry, action: "reveal", oldValue: "", newValue: "refused: wrong password" }]);
    throw httpError(403, "That password isn't right.");
  }

  const stored = dsc[encryptedKey(field)];
  if (!stored) throw httpError(404, `No ${SECRET_LABELS[field].toLowerCase()} is stored for this DSC.`);
  const value = decryptDscSecret(stored);
  await writeAudit(companyId, user._id, [{ ...entry, action: "reveal", oldValue: "", newValue: "shown" }]);
  return { field, value };
};

// Clear the download key once the DSC has been downloaded. Audited.
export const clearDownloadKey = async (companyId, dscId, userId) => {
  const dsc = await findDscOr404(companyId, dscId);
  if (!dsc.downloadKeyEncrypted) throw httpError(409, "There is no download key to clear.");
  dsc.downloadKeyEncrypted = "";
  dsc.downloadKeyClearedAt = new Date();
  dsc.downloadKeyClearedBy = userId;
  dsc.updatedBy = userId;
  await dsc.save();
  await writeAudit(companyId, userId, [
    { entity: "dsc", entityId: dsc._id, entityLabel: `Slot ${dsc.slotNo}`, action: "clear", field: "downloadKey", oldValue: "(set)", newValue: "cleared after download" },
  ]);
  return publicDsc((await populateDsc(CompanyDsc.findById(dsc._id)).lean()));
};

// --------------------------------------------------
// Custody
// --------------------------------------------------

// Pure. The next custody state and the log entry for an action, or throws.
//   action: issue | cancel_issue | accept_issue | decline_issue | request_return | accept_return
//   dsc:    { slotNo, custody: { status, holder, pendingTo } }
//   actor:  { userId, employeeId? }   (employeeId: the actor's own employee)
//   employee: { _id, name }  (issue: the employee it goes to)
//   names:  { holder?, pendingTo? } employee names for the log
export const custodyTransition = ({ action, dsc, actor, employee = null, names = {}, now = new Date() }) => {
  const custody = dsc.custody || { status: "in_box" };
  const status = custody.status || "in_box";
  const entry = { at: now, by: actor.userId, slotNo: dsc.slotNo, acceptedBy: null, note: "" };
  const need = (expected, message) => {
    if (status !== expected) throw httpError(409, message);
  };
  const mine = (id) => same(id, actor.employeeId);

  switch (action) {
    case "issue":
      need("in_box", "This DSC isn't in the box: it can't be issued now.");
      if (!employee?._id) throw httpError(400, "Choose the employee to issue it to.");
      return {
        custody: { status: "issue_pending", holder: null, pendingTo: employee._id, since: now },
        entry: { ...entry, action: "issued", employee: employee._id, from: "box", to: employee.name || "" },
      };
    case "cancel_issue":
      need("issue_pending", "There is no pending issue to cancel.");
      return {
        custody: { status: "in_box", holder: null, pendingTo: null, since: now },
        entry: { ...entry, action: "issue_cancelled", employee: custody.pendingTo, from: names.pendingTo || "", to: "box" },
      };
    case "accept_issue":
      need("issue_pending", "This DSC isn't waiting for you to accept it.");
      if (!mine(custody.pendingTo)) throw httpError(403, "This DSC was issued to someone else.");
      return {
        custody: { status: "with_employee", holder: custody.pendingTo, pendingTo: null, since: now },
        entry: { ...entry, action: "issue_accepted", employee: custody.pendingTo, from: "box", to: names.pendingTo || "", acceptedBy: actor.userId },
      };
    case "decline_issue":
      need("issue_pending", "This DSC isn't waiting for you to accept it.");
      if (!mine(custody.pendingTo)) throw httpError(403, "This DSC was issued to someone else.");
      return {
        custody: { status: "in_box", holder: null, pendingTo: null, since: now },
        entry: { ...entry, action: "issue_declined", employee: custody.pendingTo, from: names.pendingTo || "", to: "box" },
      };
    case "request_return":
      need("with_employee", "You don't hold this DSC.");
      if (!mine(custody.holder)) throw httpError(403, "You don't hold this DSC.");
      return {
        custody: { status: "return_pending", holder: custody.holder, pendingTo: null, since: now },
        entry: { ...entry, action: "return_requested", employee: custody.holder, from: names.holder || "", to: "box" },
      };
    case "accept_return":
      need("return_pending", "This DSC hasn't been returned yet.");
      return {
        custody: { status: "in_box", holder: null, pendingTo: null, since: now },
        entry: { ...entry, action: "return_accepted", employee: custody.holder, from: names.holder || "", to: "box", acceptedBy: actor.userId },
      };
    default:
      throw httpError(400, "Unknown DSC action.");
  }
};

// Pure. Notifications for a custody change: the employee (recipientRole
// "user") and HR's shared inbox (recipientRole "hr"). Nobody is told about
// their own action.
export const buildDscNotifications = ({ action, dsc, companyName = "", employeeName = "", employeeUserId = null, actorUserId = null }) => {
  const what = `the DSC in slot ${dsc.slotNo}${dsc.certificateNo ? ` (certificate ${dsc.certificateNo})` : ""}${companyName ? ` of ${companyName}` : ""}`;
  const toEmployee = (type, title, message) =>
    employeeUserId && !same(employeeUserId, actorUserId)
      ? { recipientRole: "user", recipient: employeeUserId, type, title, message, link: "/my-dscs", company: dsc.company || null }
      : null;
  const toHr = (type, title, message) => ({ recipientRole: "hr", recipient: null, type, title, message, link: dsc.company ? `/organization/company/${dsc.company}/signatories` : "/organization/company", company: dsc.company || null });

  const out = {
    issue: [toEmployee("DSC_ISSUED", "DSC issued to you", `HR issued you ${what}. Accept it in My DSCs once you have it.`)],
    cancel_issue: [toEmployee("DSC_ISSUE_CANCELLED", "DSC issue cancelled", `HR cancelled issuing you ${what}.`)],
    accept_issue: [toHr("DSC_ISSUE_ACCEPTED", "DSC accepted", `${employeeName} accepted ${what}.`)],
    decline_issue: [toHr("DSC_ISSUE_DECLINED", "DSC declined", `${employeeName} declined ${what}. It is back in the box.`)],
    request_return: [toHr("DSC_RETURN_REQUESTED", "DSC returned: accept it", `${employeeName} returned ${what}. Accept the return once it is back in its slot.`)],
    accept_return: [toEmployee("DSC_RETURN_ACCEPTED", "DSC return accepted", `HR accepted the return of ${what}.`)],
  }[action] || [];
  return out.filter(Boolean);
};

const AUDIT_ACTION = {
  issue: "issue",
  cancel_issue: "cancel",
  accept_issue: "accept",
  decline_issue: "decline",
  request_return: "return",
  accept_return: "accept",
};

// Apply one custody action. companyId: null for the employee's own actions
// (the DSC's company is used).
const applyCustody = async ({ dscId, companyId = null, action, actor, employeeId = null }) => {
  if (!isId(dscId)) throw httpError(400, "Invalid DSC ID.");
  const dsc = await CompanyDsc.findOne({ _id: dscId, ...(companyId ? { company: companyId } : {}) }).populate("custody.holder custody.pendingTo", EMPLOYEE_FIELDS);
  if (!dsc) throw httpError(404, "DSC not found.");

  let employee = null;
  if (action === "issue") {
    if (!isId(employeeId)) throw httpError(400, "Choose the employee to issue it to.");
    const found = await Employee.findById(employeeId).select(`${EMPLOYEE_FIELDS} status`).lean();
    if (!found) throw httpError(404, "Employee not found.");
    if (!found.user) throw httpError(400, "This employee has no HRMS login, so they can't accept the DSC. Give them a login first.");
    employee = { _id: found._id, name: nameOfEmployee(found), user: found.user };
  }

  const plain = { slotNo: dsc.slotNo, custody: { status: dsc.custody.status, holder: dsc.custody.holder?._id || null, pendingTo: dsc.custody.pendingTo?._id || null } };
  const { custody, entry } = custodyTransition({
    action,
    dsc: plain,
    actor,
    employee,
    names: { holder: nameOfEmployee(dsc.custody.holder), pendingTo: nameOfEmployee(dsc.custody.pendingTo) },
  });

  // Only if nobody changed it meanwhile.
  const result = await CompanyDsc.updateOne(
    { _id: dsc._id, "custody.status": plain.custody.status },
    { $set: { custody, updatedBy: actor.userId }, $push: { custodyLog: entry } }
  );
  if (result.modifiedCount !== 1) throw httpError(409, "Someone else changed this DSC. Reload and try again.");

  const party = action === "issue" ? employee : action === "request_return" || action === "accept_return" ? dsc.custody.holder : dsc.custody.pendingTo;
  const company = await Company.findById(dsc.company).select("name").lean();
  try {
    const notifications = buildDscNotifications({
      action,
      dsc: { slotNo: dsc.slotNo, certificateNo: dsc.certificateNo, company: dsc.company },
      companyName: company?.name || "",
      employeeName: party?.name || nameOfEmployee(party),
      employeeUserId: party?.user || null,
      actorUserId: actor.userId,
    });
    if (notifications.length) await notify(notifications);
  } catch (error) {
    logger.error(`DSC notification (${action}) failed`, { error: error });
  }

  await writeAudit(dsc.company, actor.userId, [
    {
      entity: "dsc",
      entityId: dsc._id,
      entityLabel: `Slot ${dsc.slotNo}`,
      action: AUDIT_ACTION[action],
      field: "custody",
      oldValue: plain.custody.status,
      newValue: `${custody.status}${entry.to && entry.to !== "box" ? ` (${entry.to})` : ""}`,
    },
  ]);

  return publicDsc(await populateDsc(CompanyDsc.findById(dsc._id)).lean());
};

// HR (organization.company.manage).
export const issueDsc = (companyId, dscId, employeeId, user) =>
  applyCustody({ companyId, dscId, action: "issue", employeeId, actor: { userId: user._id } });
export const cancelDscIssue = (companyId, dscId, user) => applyCustody({ companyId, dscId, action: "cancel_issue", actor: { userId: user._id } });
export const acceptDscReturn = (companyId, dscId, user) => applyCustody({ companyId, dscId, action: "accept_return", actor: { userId: user._id } });

// The employee (dsc.own.manage). Identity from the request, never the body.
const own = (employee, user) => {
  if (!employee?._id) throw httpError(403, "Your login isn't linked to an employee profile.");
  return { userId: user._id, employeeId: employee._id };
};
export const acceptDscIssue = (dscId, employee, user) => applyCustody({ dscId, action: "accept_issue", actor: own(employee, user) });
export const declineDscIssue = (dscId, employee, user) => applyCustody({ dscId, action: "decline_issue", actor: own(employee, user) });
export const returnDsc = (dscId, employee, user) => applyCustody({ dscId, action: "request_return", actor: own(employee, user) });

// My DSCs: issued to me (pending), held by me, or returned and waiting for
// HR. Secrets never included.
export const listMyDscs = async (employee) => {
  if (!employee?._id) return { dscs: [] };
  const dscs = await populateDsc(
    CompanyDsc.find({ $or: [{ "custody.holder": employee._id }, { "custody.pendingTo": employee._id }] })
      .populate("signatory", "name")
      .populate("company", "name")
      .sort({ updatedAt: -1 })
  ).lean();
  return {
    dscs: dscs.map((dsc) => ({
      ...publicDsc(dsc),
      hasTokenPassword: undefined,
      hasEkycPin: undefined,
      hasDownloadKey: undefined,
      signatory: dsc.signatory ? { _id: dsc.signatory._id, name: dsc.signatory.name } : null,
      company: dsc.company ? { _id: dsc.company._id, name: dsc.company.name } : null,
    })),
  };
};
