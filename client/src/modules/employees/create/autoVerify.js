// What the documents said -> the form, with no Apply button. Pure.
//
// For every field a document can fill (Aadhaar, PAN, cheque):
//   verified  every document that has the value agrees and it passes the
//             field's rule: it is filled (unless HR typed the field by
//             hand) and marked "Verified · <source>".
//   check     the documents disagree (e.g. date of birth on Aadhaar vs
//             PAN), a value fails its rule, or the Aadhaar check digit
//             fails: nothing is filled; the field shows the reason and the
//             OCR table offers "Choose value".
//             A PAN whose characters were repaired from the scan (e.g.
//             7 -> Z) is always "check": HR confirms it by choosing it.
//   kept      HR typed something else by hand: never overwritten.
// Editing a verified field removes the mark and adds an audit entry
// (editField). Choosing between documents is audited too (chooseValue).
//
// form.verified: path -> { source, value }   form.manual: path -> true
// form.audit:    [{ field, action, source, at }]
// form.reads:    what each document said (never a full Aadhaar number)

import { RULES } from "../../../shared/fieldRules.js";
import { compareNames } from "../ocr/nameMatch.js";
import { getIn, setIn } from "./formModel.js";

const text = (value) => String(value ?? "").trim();

// What is kept of a read (in the draft too): never a full Aadhaar number
// (the extractors only return the last 4).
export const storedRead = (kind, read) => {
  if (!read) return null;
  if (kind === "aadhaar") {
    const a = read.address || {};
    return {
      source: read.source || "ocr",
      name: text(read.name),
      dob: text(read.dob),
      gender: text(read.gender),
      aadhaarLast4: text(read.aadhaarLast4).slice(-4),
      checksumValid: read.checksumValid ?? null,
      address: { pin: text(a.pin), line1: text(a.line1), locality: text(a.locality), city: text(a.city), district: text(a.district), state: text(a.state) },
    };
  }
  if (kind === "pan") {
    return { pan: text(read.pan).toUpperCase(), panRepaired: Boolean(read.panRepaired), name: text(read.name), fatherName: text(read.fatherName), dob: text(read.dob) };
  }
  if (kind === "cheque") return { holderName: text(read.holderName), ifsc: text(read.ifsc).toUpperCase(), accountNumber: text(read.accountNumber), micr: text(read.micr) };
  return null;
};


export const SOURCE_LABEL = { aadhaar: "Aadhaar", pan: "PAN", cheque: "Cheque", branch: "IFSC lookup" };

const GENDER = { M: "Male", F: "Female", T: "Transgender", MALE: "Male", FEMALE: "Female", TRANSGENDER: "Transgender" };

const titleCase = (value) =>
  text(value)
    .toLowerCase()
    .replace(/(^|[\s'.-])([a-z])/g, (_, sep, letter) => sep + letter.toUpperCase());

// "RAO ASHA KUMARI" -> first / middle / last
export const splitName = (name) => {
  const words = titleCase(name).split(/\s+/).filter(Boolean);
  if (words.length === 0) return { firstName: "", middleName: "", lastName: "" };
  if (words.length === 1) return { firstName: words[0], middleName: "", lastName: "" };
  return { firstName: words[0], middleName: words.slice(1, -1).join(" "), lastName: words[words.length - 1] };
};

// The fields documents fill: key, label, the form paths it fills, the
// rule each path must pass, and how to compare two documents' values.
const NAME_PATHS = ["personal.firstName", "personal.middleName", "personal.lastName"];
const FIELDS = [
  { key: "name", label: "Name", paths: NAME_PATHS, rule: "name", compare: "name" },
  { key: "dateOfBirth", label: "Date of birth", paths: ["personal.dateOfBirth"], rule: "dob" },
  { key: "gender", label: "Gender", paths: ["personal.gender"] },
  { key: "fatherName", label: "Father's name", paths: ["personal.fatherName"], rule: "name", compare: "name" },
  { key: "aadhaarLast4", label: "Aadhaar (last 4 digits)", paths: ["identity.aadhaarLast4"], rule: "aadhaar", mask: (v) => `XXXX XXXX ${v}` },
  { key: "panNumber", label: "PAN", paths: ["identity.panNumber"], rule: "pan" },
  { key: "pin", label: "PIN code", paths: ["contact.current.pin"], rule: "pin" },
  { key: "line1", label: "Address line 1", paths: ["contact.current.line1"], rule: "address" },
  { key: "locality", label: "Locality", paths: ["contact.current.locality"], rule: "place" },
  { key: "city", label: "City", paths: ["contact.current.city"], rule: "place" },
  { key: "district", label: "District", paths: ["contact.current.district"], rule: "place" },
  { key: "state", label: "State", paths: ["contact.current.state"], rule: "place" },
  { key: "accountHolderName", label: "Account holder name", paths: ["bank.accountHolderName"], rule: "name", compare: "name" },
  { key: "ifscCode", label: "IFSC", paths: ["bank.ifscCode"], rule: "ifsc" },
  { key: "accountNumber", label: "Account number", paths: ["bank.accountNumber"], rule: "accountNumber" },
  { key: "micr", label: "MICR", paths: ["bank.micr"], rule: "micr" },
];

export const FIELD_KEYS = FIELDS.map((f) => f.key);

// What each document says, as [{ key, source, value }].
export const valuesFromReads = (reads = {}) => {
  const out = [];
  const add = (key, source, value) => {
    const v = text(value);
    if (v) out.push({ key, source, value: v });
  };
  const { aadhaar, pan, cheque, branch } = reads;
  if (aadhaar) {
    add("name", "aadhaar", aadhaar.name);
    add("dateOfBirth", "aadhaar", aadhaar.dob);
    add("gender", "aadhaar", GENDER[text(aadhaar.gender).toUpperCase()]);
    add("aadhaarLast4", "aadhaar", aadhaar.aadhaarLast4);
    const a = aadhaar.address || {};
    add("pin", "aadhaar", a.pin);
    add("line1", "aadhaar", a.line1);
    add("locality", "aadhaar", a.locality);
    add("city", "aadhaar", a.city);
    add("district", "aadhaar", a.district);
    add("state", "aadhaar", a.state);
  }
  if (pan) {
    add("panNumber", "pan", text(pan.pan).toUpperCase());
    add("name", "pan", pan.name);
    add("fatherName", "pan", pan.fatherName);
    add("dateOfBirth", "pan", pan.dob);
  }
  if (cheque) {
    add("accountHolderName", "cheque", cheque.holderName);
    add("ifscCode", "cheque", text(cheque.ifsc).toUpperCase());
    add("accountNumber", "cheque", cheque.accountNumber);
    add("micr", "cheque", cheque.micr);
  }
  if (branch?.micr) add("micr", "branch", branch.micr);
  return out;
};

const agree = (field, a, b) => (field.compare === "name" ? compareNames(a, b).status === "match" : text(a).toUpperCase() === text(b).toUpperCase());

// The form values a document value becomes ({ path: value }).
const toPaths = (field, value) => {
  if (field.key === "name") return splitName(value);
  if (field.compare === "name") return { [field.paths[0]]: titleCase(value) };
  if (field.key === "aadhaarLast4") return { [field.paths[0]]: `XXXX XXXX ${value.slice(-4)}` };
  if (field.key === "pin" || field.key === "accountNumber" || field.key === "micr") return { [field.paths[0]]: value.replace(/\D/g, "") };
  if (["line1", "locality", "city", "district", "state"].includes(field.key)) return { [field.paths[0]]: field.key === "line1" ? value : titleCase(value) };
  return { [field.paths[0]]: value };
};
const pathValues = (field, value) => {
  const values = toPaths(field, value);
  if (field.key !== "name") return values;
  return { "personal.firstName": values.firstName, "personal.middleName": values.middleName, "personal.lastName": values.lastName };
};

const ctxToday = (ctx) => ({ today: ctx.today });
const employeeName = (form) => [form.personal?.firstName, form.personal?.middleName, form.personal?.lastName].map(text).filter(Boolean).join(" ");
// The employee's name: as entered, else as the Aadhaar / PAN says (title case).
const personName = (form, values) => employeeName(form) || titleCase(values.find((v) => v.key === "name")?.value || "");

// One row per document field: { key, label, status, value, sources:
// [{source, value}], reason, options (when status is check), paths, display }
export const evaluate = (form, ctx = {}) => {
  const values = valuesFromReads(form.reads);
  const rows = [];
  for (const field of FIELDS) {
    const found = values.filter((v) => v.key === field.key);
    if (!found.length) continue;
    const row = { key: field.key, label: field.label, paths: field.paths, sources: found.map(({ source, value }) => ({ source, value })) };

    // 1. Every value passes its rule.
    const failing = field.rule ? found.find((v) => RULES[field.rule].check(v.value, { ...ctxToday(ctx), dob: form.personal?.dateOfBirth })) : null;
    // 2. The documents agree.
    const disagree = found.find((v) => !agree(field, v.value, found[0].value));
    // 3. Aadhaar: the check digit of a full number.
    const badChecksum = field.key === "aadhaarLast4" && form.reads?.aadhaar?.checksumValid === false;
    // 4. A PAN repaired from look-alike characters.
    const repairedPan = field.key === "panNumber" && form.reads?.pan?.panRepaired === true;

    if (disagree) {
      row.status = "check";
      row.reason = `${found.map((v) => `${SOURCE_LABEL[v.source]} says ${field.mask ? field.mask(v.value) : v.value}`).join(", ")}.`;
      row.options = found;
    } else if (failing) {
      row.status = "check";
      row.reason = `${SOURCE_LABEL[failing.source]}: ${RULES[field.rule].check(failing.value, { ...ctxToday(ctx), dob: form.personal?.dateOfBirth })}`;
      row.options = [];
    } else if (field.key === "accountHolderName" && personName(form, values) && compareNames(found[0].value, personName(form, values)).status === "mismatch") {
      // The salary account must be the employee's own.
      row.status = "check";
      row.reason = `The cheque's holder (${found[0].value}) doesn't match the employee's name (${personName(form, values)}).`;
      row.options = [];
    } else if (repairedPan) {
      row.status = "check";
      row.reason = "Some characters of the PAN were corrected from the scan. Check it against the card, then choose it or type it.";
      row.options = found;
    } else if (badChecksum) {
      row.status = "check";
      row.reason = "The Aadhaar number's check digit doesn't match: it may be misread. Check the card.";
      row.options = [];
    } else {
      // Agreeing values: take the most complete one (most name words, then
      // the longest: "Asha Kumari Rao" over "Asha K Rao").
      const words = (v) => v.value.split(/\s+/).length;
      const best = field.compare === "name" ? [...found].sort((a, b) => words(b) - words(a) || b.value.length - a.value.length)[0] : found[0];
      row.value = best.value;
      row.source = found.map((v) => SOURCE_LABEL[v.source]).filter((s, i, all) => all.indexOf(s) === i).join(" + ");
      row.fill = pathValues(field, best.value);
      const kept = Object.entries(row.fill).some(([path, value]) => form.manual?.[path] && text(getIn(form, path)) && text(getIn(form, path)) !== text(value));
      row.status = kept ? "kept" : "verified";
      if (kept) row.reason = "You typed a different value; it wasn't overwritten.";
    }
    row.display = field.mask ? (v) => field.mask(v) : (v) => v;
    rows.push(row);
  }
  return rows;
};

// Fill and mark every verified row; clear marks no longer backed by a
// document. Returns the same form object when nothing changes.
export const applyVerified = (form, ctx = {}) => {
  const rows = evaluate(form, ctx);
  let next = form;
  const verified = {};
  for (const row of rows) {
    if (row.status !== "verified") continue;
    for (const [path, value] of Object.entries(row.fill)) {
      const current = text(getIn(next, path));
      // Never overwrite a value HR typed by hand (an empty middle name
      // from the document doesn't count as a value either).
      if (form.manual?.[path] && current !== text(value)) continue;
      if (!text(value)) continue;
      if (current !== text(value)) next = setIn(next, path, value);
      verified[path] = { source: row.source, value: text(value) };
    }
  }
  const before = JSON.stringify(form.verified || {});
  if (before !== JSON.stringify(verified)) next = { ...next, verified };
  return next;
};

// The OCR table header: "N details read · M filled and verified", "K need your check".
export const summary = (rows) => ({
  read: rows.length,
  verified: rows.filter((row) => row.status === "verified").length,
  check: rows.filter((row) => row.status === "check").length,
});

// HR edits a field: it becomes theirs (documents won't overwrite it); a
// verified mark is removed and audited.
export const editField = (form, path, value, at = new Date().toISOString()) => {
  let next = setIn(form, path, value);
  next = { ...next, manual: { ...(form.manual || {}), [path]: true } };
  const mark = form.verified?.[path];
  if (mark && text(value) !== text(mark.value)) {
    const verified = { ...form.verified };
    delete verified[path];
    next = { ...next, verified, audit: [...(form.audit || []), { field: path, action: "verification_removed", source: mark.source, at }] };
  }
  return next;
};

// HR picks one document's value for a field the documents disagree on.
export const chooseValue = (form, key, source, ctx = {}, at = new Date().toISOString()) => {
  const row = evaluate(form, ctx).find((r) => r.key === key);
  const option = row?.options?.find((o) => o.source === source);
  if (!option) return form;
  const field = FIELDS.find((f) => f.key === key);
  let next = form;
  const manual = { ...(form.manual || {}) };
  for (const [path, value] of Object.entries(pathValues(field, option.value))) {
    next = setIn(next, path, value);
    manual[path] = true;
  }
  return { ...next, manual, audit: [...(form.audit || []), { field: key, action: "value_chosen", source: SOURCE_LABEL[source], at }] };
};

// Per form path: { state: "verified", source } | { state: "check", reason }
// for FormField (green or amber). A check is shown only while HR hasn't
// filled the field themselves.
export const fieldMarks = (form, rows) => {
  const marks = {};
  for (const [path, mark] of Object.entries(form.verified || {})) {
    if (text(getIn(form, path)) === text(mark.value)) marks[path] = { state: "verified", source: mark.source };
  }
  for (const row of rows) {
    if (row.status !== "check") continue;
    for (const path of row.paths) {
      if (!(form.manual?.[path] && text(getIn(form, path)))) marks[path] = { state: "check", reason: row.reason };
    }
  }
  return marks;
};

// Checks still open, for Review: [{ path, label, message }]
export const openChecks = (form, ctx = {}) => {
  const rows = evaluate(form, ctx);
  const marks = fieldMarks(form, rows);
  return rows
    .filter((row) => row.status === "check" && row.paths.some((path) => marks[path]?.state === "check"))
    .map((row) => ({ path: row.paths[0], label: row.label, message: row.reason, kind: "check" }));
};
