// The Create employee request checked with the same field rules as the
// form (shared/validation/fieldRules.js). Returns { path: message } with
// the form's field paths, so the page can point at each field; {} when
// every value is valid. Required items are checked by the controller.

import { RULES } from "../../../shared/validation/fieldRules.js";
import { directoryNames, placeError } from "../../organization/services/placeCheck.js";

const text = (value) => (value === null || value === undefined ? "" : String(value).trim());

export const checkCreateFields = (body = {}, { today } = {}) => {
  const errors = {};
  const personal = body.personal || {};
  const contact = body.contact || {};
  const emergency = body.emergencyContact || {};
  const bank = body.bank || {};
  const statutory = body.statutory || {};
  const ctx = { today, dob: text(personal.dateOfBirth) };

  const check = (path, rule, value, label) => {
    const v = text(value);
    if (!v) return;
    const message = RULES[rule].check(v, ctx);
    if (message) errors[path] = message.replace(/^(Name|This|Address) /, `${label} `);
  };

  check("personal.firstName", "name", personal.firstName, "First name");
  check("personal.middleName", "name", personal.middleName, "Middle name");
  check("personal.lastName", "name", personal.lastName, "Last name");
  check("personal.fatherName", "name", personal.fatherName, "Father's name");
  check("personal.dateOfBirth", "dob", personal.dateOfBirth);
  check("personal.nationality", "place", personal.nationality, "Nationality");
  check("identity.aadhaarLast4", "aadhaar", personal.aadhaarLast4);
  check("identity.panNumber", "pan", personal.panNumber);
  check("identity.passportNumber", "passport", personal.passportNumber);
  check("identity.voterId", "voterId", personal.voterIdNumber);
  check("identity.drivingLicence", "drivingLicence", personal.drivingLicenceNumber);

  check("contact.phone", "mobile", body.phone);
  check("contact.alternatePhone", "mobile", contact.alternatePhone);
  check("contact.personalEmail", "email", contact.personalEmail);
  check("login.email", "email", body.email);
  for (const [key, address] of [["current", contact.currentAddress], ["permanent", contact.permanentAddress]]) {
    if (!address) continue;
    check(`contact.${key}.pin`, "pin", address.pincode);
    check(`contact.${key}.line1`, "address", address.addressLine, "Address line 1");
    check(`contact.${key}.line2`, "address", address.addressLine2, "Address line 2");
    // Place fields: names from the PIN directory are accepted as they are.
    const names = directoryNames(address.pincode);
    for (const field of ["locality", "city", "district", "state"]) {
      const message = placeError(field, address[field], names);
      if (message) errors[`contact.${key}.${field}`] = message;
    }
  }
  check("contact.emergency.name", "name", emergency.name, "Emergency contact name");
  check("contact.emergency.relationship", "name", emergency.relationship, "Relationship");
  check("contact.emergency.phone", "mobile", emergency.phone);

  check("job.joiningDate", "doj", body.joiningDate);
  check("job.workLocation", "place", body.workLocation, "Work location");
  check("job.probationMonths", "probation", body.probationMonths);
  check("job.noticeDays", "notice", body.noticePeriodDays);
  check("job.annualCtc", "ctc", body.annualCtc);

  check("bank.accountHolderName", "name", bank.accountHolderName, "Account holder name");
  check("bank.accountNumber", "accountNumber", bank.accountNumber);
  check("bank.ifscCode", "ifsc", bank.ifscCode);
  check("bank.micr", "micr", bank.micr);
  check("statutory.uan", "uan", statutory.uan);
  check("statutory.esicNumber", "esicIp", statutory.esicNumber);

  const education = Array.isArray(body.education) ? body.education : [];
  education.forEach((item, i) => {
    check(`education.items.${i}.institution`, "place", item?.institution, "Institution");
    check(`education.items.${i}.boardOrUniversity`, "place", item?.boardOrUniversity, "Board / university");
    check(`education.items.${i}.passingYear`, "year", item?.passingYear);
    check(`education.items.${i}.marks`, "score", item?.marks);
  });

  return errors;
};

// The verification record sent with the employee: which fields documents
// verified and HR's changes to them. Field names and sources only (no
// values); anything malformed is dropped. by: the HR user creating it.
const FIELD = /^[A-Za-z][A-Za-z0-9.]{0,80}$/;
const ACTIONS = new Set(["verification_removed", "value_chosen"]);
const SOURCE = /^[A-Za-z +]{1,40}$/;

export const cleanVerification = (input, { by, at = new Date() } = {}) => {
  const verified = (Array.isArray(input?.verified) ? input.verified : [])
    .filter((item) => FIELD.test(text(item?.field)) && SOURCE.test(text(item?.source)))
    .slice(0, 100)
    .map((item) => ({ field: text(item.field), source: text(item.source) }));
  const audit = (Array.isArray(input?.audit) ? input.audit : [])
    .filter((item) => FIELD.test(text(item?.field)) && ACTIONS.has(text(item?.action)) && SOURCE.test(text(item?.source)))
    .slice(-200)
    .map((item) => {
      const when = new Date(text(item.at));
      return { field: text(item.field), action: text(item.action), source: text(item.source), at: Number.isNaN(when.getTime()) ? at : when, by };
    });
  return { verified, audit, recordedAt: at, recordedBy: by };
};
