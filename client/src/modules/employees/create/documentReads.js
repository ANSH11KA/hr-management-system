// What a scanned document said -> review rows (OcrReviewTable) -> the
// form. Pure; nothing reaches the form until HR applies selected rows.
//
// A read is kept in form.reads (for the cross-check badges) without the
// full Aadhaar number: the extractors only ever return the last 4.

import { panError } from "../ocr/panExtract.js";
import { accountNumberError, ifscError, micrError } from "../ocr/chequeExtract.js";

const text = (value) => String(value ?? "").trim();

// "RAO ASHA KUMARI" -> first / middle / last
export const splitName = (name) => {
  const words = text(name).split(/\s+/).filter(Boolean);
  const title = (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  if (words.length === 0) return { firstName: "", middleName: "", lastName: "" };
  if (words.length === 1) return { firstName: title(words[0]), middleName: "", lastName: "" };
  return {
    firstName: title(words[0]),
    middleName: words.slice(1, -1).map(title).join(" "),
    lastName: title(words[words.length - 1]),
  };
};

const GENDER = { M: "Male", F: "Female", T: "Transgender", MALE: "Male", FEMALE: "Female", TRANSGENDER: "Transgender" };
const genderLabel = (value) => GENDER[text(value).toUpperCase()] || "";

const fullName = (personal) => [personal.firstName, personal.middleName, personal.lastName].map(text).filter(Boolean).join(" ");

const row = (field, label, extracted, current, extra = {}) =>
  text(extracted) ? [{ field, label, extracted: text(extracted), current: text(current), ...extra }] : [];

// --------------------------------------------------
// Aadhaar
// --------------------------------------------------

export const aadhaarRows = (read, form) => {
  if (!read) return [];
  const checksumWarning =
    read.checksumValid === false ? "The number's check digit doesn't match: it may be misread. Check the card." : undefined;
  const name = splitName(read.name);
  const rows = [
    ...row("aadhaarLast4", "Aadhaar (last 4 digits)", read.aadhaarLast4, form.identity.aadhaarLast4, {
      extractedLabel: read.aadhaarLast4 ? `XXXX XXXX ${read.aadhaarLast4}` : undefined,
      currentLabel: form.identity.aadhaarLast4 ? `XXXX XXXX ${form.identity.aadhaarLast4}` : "",
      warning: checksumWarning,
    }),
    ...row("name", "Name", read.name, fullName(form.personal), { destination: "First, middle and last name", split: name }),
    ...row("dateOfBirth", "Date of birth", read.dob, form.personal.dateOfBirth),
    ...row("gender", "Gender", genderLabel(read.gender), form.personal.gender),
  ];
  if (read.address && text(read.address.pin)) {
    const a = read.address;
    rows.push({
      field: "address",
      label: "Address",
      extracted: [a.line1, a.locality, a.city, a.district, a.state, a.pin].map(text).filter(Boolean).join(", "),
      current: [form.contact.current.line1, form.contact.current.city, form.contact.current.pin].map(text).filter(Boolean).join(", "),
      destination: "Current address (PIN first)",
    });
  }
  return rows;
};

// --------------------------------------------------
// PAN
// --------------------------------------------------

export const panRows = (read, form) => {
  if (!read) return [];
  return [
    ...row("panNumber", "PAN", read.pan, form.identity.panNumber, { error: read.pan ? panError(read.pan) || undefined : undefined }),
    ...row("name", "Name", read.name, fullName(form.personal), { destination: "First, middle and last name" }),
    ...row("fatherName", "Father's name", read.fatherName, form.personal.fatherName),
    ...row("dateOfBirth", "Date of birth", read.dob, form.personal.dateOfBirth),
  ];
};

// --------------------------------------------------
// Cheque
// --------------------------------------------------

export const chequeRows = (read, form) => {
  if (!read) return [];
  return [
    ...row("accountHolderName", "Account holder name", read.holderName, form.bank.accountHolderName),
    ...row("ifscCode", "IFSC", read.ifsc, form.bank.ifscCode, { error: read.ifsc ? ifscError(read.ifsc) || undefined : undefined }),
    ...row("accountNumber", "Account number", read.accountNumber, form.bank.accountNumber, {
      error: read.accountNumber ? accountNumberError(read.accountNumber) || undefined : undefined,
      destination: "Account number (type it again below to confirm)",
    }),
    ...row("micr", "MICR", read.micr, form.bank.micr, { error: read.micr ? micrError(read.micr) || undefined : undefined }),
  ];
};

// --------------------------------------------------
// Apply
// --------------------------------------------------

// selected: { field: extractedValue } from OcrReviewTable.onApply
export const applyRead = (form, kind, read, selected) => {
  const next = structuredClone(form);
  next.reads = { ...next.reads, [kind]: storedRead(kind, read) };
  const has = (field) => Object.prototype.hasOwnProperty.call(selected, field);

  if (has("name")) Object.assign(next.personal, splitName(selected.name));
  if (has("dateOfBirth")) next.personal.dateOfBirth = selected.dateOfBirth;
  if (has("gender")) next.personal.gender = selected.gender;
  if (has("fatherName")) next.personal.fatherName = selected.fatherName;

  if (kind === "aadhaar") {
    if (has("aadhaarLast4")) {
      next.identity.aadhaarLast4 = selected.aadhaarLast4;
      next.identity.aadhaarSource = read.source || "ocr";
    }
    if (has("address") && read.address) {
      const a = read.address;
      // PIN first: AddressFields looks the PIN up and fills what's empty.
      next.contact.current = {
        ...next.contact.current,
        pin: text(a.pin),
        state: text(a.state) || next.contact.current.state,
        district: text(a.district) || next.contact.current.district,
        city: text(a.city) || next.contact.current.city,
        locality: text(a.locality) || next.contact.current.locality,
        line1: text(a.line1) || next.contact.current.line1,
      };
    }
  }
  if (kind === "pan" && has("panNumber")) next.identity.panNumber = text(selected.panNumber).toUpperCase();

  if (kind === "cheque") {
    if (has("accountHolderName")) next.bank.accountHolderName = selected.accountHolderName;
    if (has("ifscCode")) next.bank.ifscCode = text(selected.ifscCode).toUpperCase();
    if (has("accountNumber")) {
      next.bank.accountNumber = selected.accountNumber;
      next.bank.confirmAccountNumber = ""; // must be typed again
    }
    if (has("micr")) next.bank.micr = selected.micr;
  }
  return next;
};

// What is kept of a read for the cross-checks (never a full number; the
// cheque's account number isn't needed for them either).
export const storedRead = (kind, read) => {
  if (!read) return null;
  if (kind === "aadhaar") return { source: read.source || "ocr", name: text(read.name), dob: text(read.dob), yearOfBirth: text(read.yearOfBirth), aadhaarLast4: text(read.aadhaarLast4) };
  if (kind === "pan") return { name: text(read.name), dob: text(read.dob), fatherName: text(read.fatherName) };
  if (kind === "cheque") return { holderName: text(read.holderName), micr: text(read.micr), ifsc: text(read.ifsc) };
  return null;
};

// The branch MICR (IFSC lookup) vs the cheque MICR.
export const micrCheck = (form) => {
  const branch = text(form.reads?.branch?.micr);
  const entered = text(form.bank.micr);
  if (!branch || !entered) return null;
  return { id: "micr-branch", label: "Cheque MICR vs the branch's MICR", status: branch === entered ? "match" : "mismatch", detail: `${entered} / ${branch}` };
};
