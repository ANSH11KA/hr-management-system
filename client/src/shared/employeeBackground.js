// Education, emergency contacts, previous employment and references: the
// lists, the empty entries, the checks and what is stored. Shared by the
// server and the client.
//
// The canonical file is server/src/shared/validation/employeeBackground.js;
// the client has an identical copy at client/src/shared/employeeBackground.js
// (each imports its own fieldRules.js beside it). test/employeeBackground.test.js
// fails if the two differ. Pure.
//
// These sections hold personal data of the employee and of other people
// (contacts, referees): only HR and the employee see them, and nothing
// from them is logged.
//
// checkBackground(background, ctx) -> { path: message }, with the form's
// paths: "education.0.passingYear", "emergencyContacts.1.phone",
// "employmentHistory.0.toDate", "references.0.email", and a few list
// paths ("emergencyContacts", "employmentHistory", "references") for
// what is missing as a whole. ctx: { today, dob, ownPhone, parts }.
//   parts   which sections to check: any of "education", "emergency",
//           "employment" (default all three)
// normaliseBackground(background) -> what is stored: trimmed, phones as 10
// digits, emails in lower case, years and marks as numbers, wholly empty
// entries left out, previous employment and references emptied for a
// fresher.

import { RULES, checkAs, isRealDate } from "./fieldRules.js";

export const QUALIFICATION_LEVELS = Object.freeze([
  "Secondary Education",
  "Higher Education",
  "Vocational Education",
  "Graduate",
  "Post Graduate",
  "Doctorate",
  "Post Doctorate",
]);

// The youngest age at which each level is usually passed: a year of
// passing earlier than birth year + this is not sensible.
export const MIN_AGE_AT_PASSING = Object.freeze({
  "Secondary Education": 13,
  "Higher Education": 15,
  "Vocational Education": 14,
  Graduate: 17,
  "Post Graduate": 19,
  Doctorate: 22,
  "Post Doctorate": 24,
});

export const RELATIONS = Object.freeze(["Father", "Mother", "Spouse", "Brother", "Sister", "Son", "Daughter", "Guardian", "Friend", "Other"]);

export const MARKS_TYPES = Object.freeze([
  { value: "percentage", label: "Percentage" },
  { value: "cgpa", label: "CGPA (out of 10)" },
]);

export const LIMITS = Object.freeze({
  qualifications: 10,
  employers: 15,
  emergencyContacts: 2,
  references: 2,
  course: 100,
  specialization: 100,
  rollNumber: 30,
  relationOther: 30,
  reason: 300,
});

export const emptyQualification = () => ({
  level: "",
  course: "",
  specialization: "",
  institution: "",
  boardOrUniversity: "",
  passingYear: "",
  marksType: "percentage",
  marks: "",
  rollNumber: "",
  certificate: null,
});
export const emptyContact = () => ({ name: "", relation: "", relationOther: "", phone: "", email: "", address: "" });
export const emptyEmployer = () => ({ company: "", designation: "", fromDate: "", toDate: "", reasonForLeaving: "", experienceLetter: null });
export const emptyReference = () => ({ name: "", company: "", designation: "", phone: "", email: "" });
export const emptyBackground = () => ({
  education: [],
  emergencyContacts: [emptyContact(), emptyContact()],
  isFresher: false,
  employmentHistory: [],
  references: [emptyReference(), emptyReference()],
});

const str = (value) => (value === null || value === undefined ? "" : String(value));
const text = (value) => str(value).trim().replace(/\s+/g, " ");
const has = (value) => text(value) !== "";
const list = (value) => (Array.isArray(value) ? value : []);

// "+91 98765 43210", "098765-43210" -> "9876543210"
export const mobileDigits = (value) => {
  let digits = str(value).replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
};

const NUMBER = /^\d{1,3}(\.\d{1,2})?$/;
// Marks: a percentage 0-100 or a CGPA 0-10, up to 2 decimals.
export const marksError = (marks, type) => {
  const v = text(marks);
  if (!v) return "";
  if (!NUMBER.test(v)) return "Enter a number, up to 2 decimals.";
  const n = Number(v);
  if (type === "cgpa") return n <= 10 ? "" : "CGPA is from 0 to 10.";
  return n <= 100 ? "" : "Percentage is from 0 to 100.";
};

// Year of passing: a 4-digit year, not in the future, and not before the
// employee could have reached that level (date of birth).
export const passingYearError = (year, { level = "", today = "", dob = "" } = {}) => {
  const v = text(year);
  if (!v) return "";
  if (!/^\d{4}$/.test(v)) return "Enter a 4-digit year.";
  const y = Number(v);
  if (today && y > Number(today.slice(0, 4))) return "Year of passing can't be in the future.";
  if (y < 1950) return "Check the year: before 1950.";
  if (dob && isRealDate(dob)) {
    const born = Number(dob.slice(0, 4));
    const minAge = MIN_AGE_AT_PASSING[level] ?? 13;
    if (y < born + minAge) return `Too early for this level: the employee was born in ${born}.`;
  }
  return "";
};

// A past date (from / to of a job): real, not in the future, not before
// the employee turned 14.
const pastDateError = (value, { today = "", dob = "" } = {}, label) => {
  const v = text(value);
  if (!v) return "";
  if (!isRealDate(v)) return "Enter a valid date.";
  if (today && v > today) return `${label} can't be in the future.`;
  if (dob && isRealDate(dob) && v < `${String(Number(dob.slice(0, 4)) + 14).padStart(4, "0")}${dob.slice(4)}`) return `${label} is before the employee turned 14.`;
  return "";
};

const lengthError = (value, max, label) => (text(value).length > max ? `${label} must be at most ${max} characters.` : "");

const blankContact = (c = {}) => !["name", "relation", "relationOther", "phone", "email", "address"].some((k) => has(c[k]));
const blankReference = (r = {}) => !["name", "company", "designation", "phone", "email"].some((k) => has(r[k]));
const blankQualification = (q = {}) => !["level", "course", "specialization", "institution", "boardOrUniversity", "passingYear", "marks", "rollNumber"].some((k) => has(q[k])) && !q.certificate;
const blankEmployer = (e = {}) => !["company", "designation", "fromDate", "toDate", "reasonForLeaving"].some((k) => has(e[k])) && !e.experienceLetter;

export const checkBackground = (background = {}, ctx = {}) => {
  const { today = "", dob = "", ownPhone = "", parts = ["education", "emergency", "employment"] } = ctx;
  const errors = {};
  const set = (path, message) => {
    if (message && !errors[path]) errors[path] = message;
  };
  const required = (path, value, label) => {
    if (!has(value)) set(path, `${label} is required.`);
  };

  if (parts.includes("education")) {
    const items = list(background.education);
    if (items.length > LIMITS.qualifications) set("education", `At most ${LIMITS.qualifications} qualifications.`);
    items.forEach((q = {}, i) => {
      if (blankQualification(q)) return;
      const p = `education.${i}`;
      if (!QUALIFICATION_LEVELS.includes(q.level)) set(`${p}.level`, "Choose the level.");
      required(`${p}.course`, q.course, "Course or degree");
      set(`${p}.course`, checkAs("orgName", text(q.course), "Course") || lengthError(q.course, LIMITS.course, "Course"));
      set(`${p}.specialization`, checkAs("orgName", text(q.specialization), "Specialisation") || lengthError(q.specialization, LIMITS.specialization, "Specialisation"));
      required(`${p}.institution`, q.institution, "Institution");
      set(`${p}.institution`, checkAs("orgName", text(q.institution), "Institution"));
      set(`${p}.boardOrUniversity`, checkAs("orgName", text(q.boardOrUniversity), "Board or university"));
      required(`${p}.passingYear`, q.passingYear, "Year of passing");
      set(`${p}.passingYear`, passingYearError(q.passingYear, { level: q.level, today, dob }));
      if (has(q.marks) && !MARKS_TYPES.some((t) => t.value === q.marksType)) set(`${p}.marksType`, "Choose percentage or CGPA.");
      set(`${p}.marks`, marksError(q.marks, q.marksType));
      set(`${p}.rollNumber`, checkAs("docNumber", text(q.rollNumber), "Roll number") || lengthError(q.rollNumber, LIMITS.rollNumber, "Roll number"));
    });
  }

  if (parts.includes("emergency")) {
    const contacts = list(background.emergencyContacts);
    if (contacts.length > LIMITS.emergencyContacts) set("emergencyContacts", "At most two emergency contacts.");
    contacts.slice(0, LIMITS.emergencyContacts).forEach((c = {}, i) => {
      if (i > 0 && blankContact(c)) return;
      const p = `emergencyContacts.${i}`;
      required(`${p}.name`, c.name, "Name");
      set(`${p}.name`, checkAs("fullName", text(c.name), "Name"));
      if (!RELATIONS.includes(c.relation)) set(`${p}.relation`, "Choose the relation.");
      if (c.relation === "Other") {
        required(`${p}.relationOther`, c.relationOther, "Relation");
        set(`${p}.relationOther`, checkAs("name", text(c.relationOther), "Relation") || lengthError(c.relationOther, LIMITS.relationOther, "Relation"));
      }
      required(`${p}.phone`, c.phone, "Phone");
      set(`${p}.phone`, RULES.mobile.check(mobileDigits(c.phone)));
      if (has(c.phone) && ownPhone && mobileDigits(c.phone) === mobileDigits(ownPhone)) set(`${p}.phone`, "This is the employee's own number; give someone else's.");
      set(`${p}.email`, RULES.email.check(text(c.email)));
      required(`${p}.address`, c.address, "Address");
      set(`${p}.address`, checkAs("longAddress", text(c.address), "Address"));
    });
    const [a, b] = contacts;
    if (a && b && has(a.phone) && has(b.phone) && mobileDigits(a.phone) === mobileDigits(b.phone)) set("emergencyContacts.1.phone", "The two emergency contacts can't have the same phone number.");
  }

  if (parts.includes("employment") && !background.isFresher) {
    const jobs = list(background.employmentHistory).filter((e) => !blankEmployer(e));
    if (!jobs.length) set("employmentHistory", "Add the previous employer, or tick Fresher.");
    if (list(background.employmentHistory).length > LIMITS.employers) set("employmentHistory", `At most ${LIMITS.employers} employers.`);
    list(background.employmentHistory).forEach((e = {}, i) => {
      if (blankEmployer(e)) return;
      const p = `employmentHistory.${i}`;
      required(`${p}.company`, e.company, "Company");
      set(`${p}.company`, checkAs("orgName", text(e.company), "Company"));
      required(`${p}.designation`, e.designation, "Designation");
      set(`${p}.designation`, checkAs("designation", text(e.designation), "Designation"));
      required(`${p}.fromDate`, e.fromDate, "From date");
      set(`${p}.fromDate`, pastDateError(e.fromDate, { today, dob }, "From date"));
      required(`${p}.toDate`, e.toDate, "To date");
      set(`${p}.toDate`, pastDateError(e.toDate, { today, dob }, "To date"));
      if (isRealDate(text(e.fromDate)) && isRealDate(text(e.toDate)) && text(e.toDate) < text(e.fromDate)) set(`${p}.toDate`, "To date can't be before the from date.");
      set(`${p}.reasonForLeaving`, lengthError(e.reasonForLeaving, LIMITS.reason, "Reason for leaving"));
    });

    const refs = list(background.references);
    if (refs.length > LIMITS.references) set("references", "At most two references.");
    refs.slice(0, LIMITS.references).forEach((r = {}, i) => {
      if (i > 0 && blankReference(r)) return;
      const p = `references.${i}`;
      required(`${p}.name`, r.name, "Name");
      set(`${p}.name`, checkAs("fullName", text(r.name), "Name"));
      required(`${p}.company`, r.company, "Company");
      set(`${p}.company`, checkAs("orgName", text(r.company), "Company"));
      required(`${p}.designation`, r.designation, "Designation");
      set(`${p}.designation`, checkAs("designation", text(r.designation), "Designation"));
      required(`${p}.phone`, r.phone, "Phone");
      set(`${p}.phone`, RULES.mobile.check(mobileDigits(r.phone)));
      required(`${p}.email`, r.email, "Email");
      set(`${p}.email`, RULES.email.check(text(r.email)));
    });
    if (!refs.length) set("references.0.name", "Name is required.");
  }
  return errors;
};

const docId = (value) => (value && /^[a-f0-9]{24}$/i.test(String(value)) ? String(value) : null);

export const normaliseBackground = (background = {}) => {
  const isFresher = background.isFresher === true;
  return {
    education: list(background.education)
      .filter((q) => !blankQualification(q))
      .map((q) => ({
        level: text(q.level),
        course: text(q.course),
        specialization: text(q.specialization),
        institution: text(q.institution),
        boardOrUniversity: text(q.boardOrUniversity),
        passingYear: has(q.passingYear) ? Number(text(q.passingYear)) : null,
        marksType: has(q.marks) ? q.marksType : "",
        marks: has(q.marks) ? Number(text(q.marks)) : null,
        rollNumber: text(q.rollNumber).toUpperCase(),
        certificate: docId(q.certificate),
      })),
    emergencyContacts: list(background.emergencyContacts)
      .slice(0, LIMITS.emergencyContacts)
      .filter((c) => !blankContact(c))
      .map((c) => ({
        name: text(c.name),
        relation: text(c.relation),
        relationOther: c.relation === "Other" ? text(c.relationOther) : "",
        phone: mobileDigits(c.phone),
        email: text(c.email).toLowerCase(),
        address: text(c.address),
      })),
    isFresher,
    employmentHistory: isFresher
      ? []
      : list(background.employmentHistory)
          .filter((e) => !blankEmployer(e))
          .map((e) => ({
            company: text(e.company),
            designation: text(e.designation),
            fromDate: text(e.fromDate),
            toDate: text(e.toDate),
            reasonForLeaving: text(e.reasonForLeaving),
            experienceLetter: docId(e.experienceLetter),
          })),
    references: isFresher
      ? []
      : list(background.references)
          .slice(0, LIMITS.references)
          .filter((r) => !blankReference(r))
          .map((r) => ({ name: text(r.name), company: text(r.company), designation: text(r.designation), phone: mobileDigits(r.phone), email: text(r.email).toLowerCase() })),
  };
};

// A stored background back into form entries (two contact and reference
// slots always shown).
export const backgroundToForm = (stored = {}) => {
  const pad = (items, empty, n) => [...items, ...Array.from({ length: Math.max(0, n - items.length) }, empty)].slice(0, n);
  return {
    education: list(stored.education).map((q) => ({ ...emptyQualification(), ...q, passingYear: q.passingYear ?? "", marks: q.marks ?? "", marksType: q.marksType || "percentage" })),
    emergencyContacts: pad(list(stored.emergencyContacts).map((c) => ({ ...emptyContact(), ...c })), emptyContact, 2),
    isFresher: stored.isFresher === true,
    employmentHistory: list(stored.employmentHistory).map((e) => ({ ...emptyEmployer(), ...e })),
    references: pad(list(stored.references).map((r) => ({ ...emptyReference(), ...r })), emptyReference, 2),
  };
};
