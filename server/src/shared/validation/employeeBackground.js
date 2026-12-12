// Education (by level, shown as tabs), certifications, emergency
// contacts, previous employment and references: the lists, the empty
// entries, the checks and what is stored. Shared by the server and the
// client. (The resume is a document of its own, not part of this.)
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
// fresher, education emptied when it is marked not applicable.
//
// Education levels: the stored values are QUALIFICATION_LEVELS (records
// saved before keep working); EDUCATION_TABS gives each its tab, its name
// on screen ("High School" for "Secondary Education", "Intermediate" for
// "Higher Education") and its fields (EDUCATION_FIELDS).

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

// The education tabs, in order: key, the stored level, the name on screen.
export const EDUCATION_TABS = Object.freeze([
  { key: "highSchool", level: "Secondary Education", label: "High School" },
  { key: "intermediate", level: "Higher Education", label: "Intermediate" },
  { key: "vocational", level: "Vocational Education", label: "Vocational" },
  { key: "graduate", level: "Graduate", label: "Graduate" },
  { key: "postGraduate", level: "Post Graduate", label: "Post Graduate" },
  { key: "doctorate", level: "Doctorate", label: "Doctorate" },
  { key: "postDoctorate", level: "Post Doctorate", label: "Post Doctorate" },
]);
export const levelLabel = (level) => EDUCATION_TABS.find((t) => t.level === level)?.label || String(level || "");

export const STREAMS = Object.freeze(["Science", "Commerce", "Arts", "Other"]);

// The fields of each level, in order: [key, label, required]. A level not
// in the list (a record saved before, or a bad value) gets GENERIC_FIELDS.
const MARKS = [["marksType", "Marks as", false], ["marks", "Marks", false]];
export const EDUCATION_FIELDS = Object.freeze({
  "Secondary Education": [["boardOrUniversity", "Board", false], ["institution", "School", true], ["passingYear", "Year of passing", true], ...MARKS, ["rollNumber", "Roll number", false]],
  "Higher Education": [["stream", "Stream", false], ["boardOrUniversity", "Board", false], ["institution", "School or college", true], ["passingYear", "Year of passing", true], ...MARKS, ["rollNumber", "Roll number", false]],
  "Vocational Education": [["course", "Trade or course", true], ["institution", "Institute", true], ["passingYear", "Year", true]],
  Graduate: [["course", "Degree", true], ["specialization", "Specialisation", false], ["institution", "College", true], ["boardOrUniversity", "University", false], ["passingYear", "Year of passing", true], ...MARKS, ["rollNumber", "Roll or registration number", false]],
  "Post Graduate": [["course", "Degree", true], ["specialization", "Specialisation", false], ["institution", "College", true], ["boardOrUniversity", "University", false], ["passingYear", "Year of passing", true], ...MARKS, ["rollNumber", "Roll or registration number", false]],
  Doctorate: [["course", "Subject or thesis title", true], ["boardOrUniversity", "University", true], ["passingYear", "Year", true]],
  "Post Doctorate": [["course", "Research area", true], ["institution", "Institution", true], ["fromYear", "From year", true], ["passingYear", "To year", false]],
});
export const GENERIC_FIELDS = Object.freeze([["course", "Course or degree", true], ["specialization", "Specialisation", false], ["institution", "Institution", true], ["boardOrUniversity", "Board or university", false], ["passingYear", "Year of passing", true], ...MARKS, ["rollNumber", "Roll or registration number", false]]);
export const fieldsForLevel = (level) => EDUCATION_FIELDS[level] || GENERIC_FIELDS;

// A level for an entry saved without one, from its course text ("10th",
// "B.Tech"); "" when unsure (the entry then waits on its own tab until HR
// chooses).
const LEVEL_GUESSES = [
  ["Post Doctorate", /post[\s-]?doc/i],
  ["Doctorate", /\b(ph\.?\s?d|doctor(ate)? of philosophy|d\.?phil)\b/i],
  ["Post Graduate", /\b(m\.?\s?(tech|e|sc|a|com|ba|ca|s|d|phil)|master'?s?|mba|mca|post[\s-]?graduat\w*|pg\b)/i],
  ["Graduate", /\b(b\.?\s?(tech|e|sc|a|com|ba|ca|ed|arch|pharm)|bachelor'?s?|graduat\w*|mbbs|llb)\b/i],
  ["Vocational Education", /\b(iti|diploma|polytechnic|vocational|trade)\b/i],
  ["Higher Education", /\b(12(th)?|xii|intermediate|higher secondary|hsc|senior secondary|plus two)\b/i],
  ["Secondary Education", /\b(10(th)?|x|matric\w*|high school|ssc|secondary)\b/i],
];
export const guessLevel = (course) => LEVEL_GUESSES.find(([, rx]) => rx.test(String(course || "")))?.[0] || "";

export const RELATIONS = Object.freeze(["Father", "Mother", "Spouse", "Brother", "Sister", "Son", "Daughter", "Guardian", "Friend", "Other"]);

export const MARKS_TYPES = Object.freeze([
  { value: "percentage", label: "Percentage" },
  { value: "cgpa", label: "CGPA (out of 10)" },
]);

export const LIMITS = Object.freeze({
  qualifications: 20,
  certifications: 20,
  certificateName: 120,
  certificateNumber: 40,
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
  stream: "",
  fromYear: "",
  certificate: null,
});
export const emptyCertification = () => ({ name: "", issuedBy: "", issueDate: "", validUntil: "", number: "", file: null });
export const emptyContact = () => ({ name: "", relation: "", relationOther: "", phone: "", email: "", address: "" });
export const emptyEmployer = () => ({ company: "", designation: "", fromDate: "", toDate: "", reasonForLeaving: "", experienceLetter: null });
export const emptyReference = () => ({ name: "", company: "", designation: "", phone: "", email: "" });
export const emptyBackground = () => ({
  educationNotApplicable: false,
  education: [],
  certifications: [],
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
// The level alone (a tab's new entry) doesn't make an entry.
const blankQualification = (q = {}) => !["course", "specialization", "institution", "boardOrUniversity", "passingYear", "marks", "rollNumber", "stream", "fromYear"].some((k) => has(q[k])) && !q.certificate;
const blankCertification = (c = {}) => !["name", "issuedBy", "issueDate", "validUntil", "number"].some((k) => has(c[k])) && !c.file;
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

  if (parts.includes("education") && background.educationNotApplicable !== true) {
    const items = list(background.education);
    if (items.length > LIMITS.qualifications) set("education", `At most ${LIMITS.qualifications} qualifications.`);
    items.forEach((q = {}, i) => {
      if (blankQualification(q)) return;
      const p = `education.${i}`;
      if (!QUALIFICATION_LEVELS.includes(q.level)) set(`${p}.level`, "Choose the level.");
      const fields = fieldsForLevel(q.level);
      const shown = new Set(fields.map(([key]) => key));
      for (const [key, label, isRequired] of fields) if (isRequired) required(`${p}.${key}`, q[key], label);
      const labelOf = (key, fallback) => fields.find(([k]) => k === key)?.[1] || fallback;
      if (shown.has("course")) set(`${p}.course`, checkAs("orgName", text(q.course), labelOf("course", "Course")) || lengthError(q.course, LIMITS.course, labelOf("course", "Course")));
      if (shown.has("specialization")) set(`${p}.specialization`, checkAs("orgName", text(q.specialization), "Specialisation") || lengthError(q.specialization, LIMITS.specialization, "Specialisation"));
      if (shown.has("institution")) set(`${p}.institution`, checkAs("orgName", text(q.institution), labelOf("institution", "Institution")));
      if (shown.has("boardOrUniversity")) set(`${p}.boardOrUniversity`, checkAs("orgName", text(q.boardOrUniversity), labelOf("boardOrUniversity", "Board or university")));
      if (shown.has("stream") && has(q.stream) && !STREAMS.includes(q.stream)) set(`${p}.stream`, "Choose the stream.");
      if (shown.has("fromYear")) set(`${p}.fromYear`, passingYearError(q.fromYear, { level: q.level, today, dob }).replace("Year of passing", "From year"));
      set(`${p}.passingYear`, passingYearError(q.passingYear, { level: q.level, today, dob }).replace("Year of passing", labelOf("passingYear", "Year of passing")));
      if (shown.has("fromYear") && /^\d{4}$/.test(text(q.fromYear)) && /^\d{4}$/.test(text(q.passingYear)) && Number(text(q.passingYear)) < Number(text(q.fromYear))) set(`${p}.passingYear`, "To year can't be before the from year.");
      if (shown.has("marks")) {
        if (has(q.marks) && !MARKS_TYPES.some((t) => t.value === q.marksType)) set(`${p}.marksType`, "Choose percentage or CGPA.");
        set(`${p}.marks`, marksError(q.marks, q.marksType));
      }
      if (shown.has("rollNumber")) set(`${p}.rollNumber`, checkAs("docNumber", text(q.rollNumber), "Roll number") || lengthError(q.rollNumber, LIMITS.rollNumber, "Roll number"));
    });
  }

  if (parts.includes("education")) {
    const certs = list(background.certifications);
    if (certs.length > LIMITS.certifications) set("certifications", `At most ${LIMITS.certifications} certifications.`);
    certs.forEach((c = {}, i) => {
      if (blankCertification(c)) return;
      const p = `certifications.${i}`;
      required(`${p}.name`, c.name, "Certificate name");
      set(`${p}.name`, checkAs("orgName", text(c.name), "Certificate name") || lengthError(c.name, LIMITS.certificateName, "Certificate name"));
      required(`${p}.issuedBy`, c.issuedBy, "Issued by");
      set(`${p}.issuedBy`, checkAs("orgName", text(c.issuedBy), "Issued by") || lengthError(c.issuedBy, LIMITS.certificateName, "Issued by"));
      required(`${p}.issueDate`, c.issueDate, "Issue date");
      if (has(c.issueDate)) {
        if (!isRealDate(text(c.issueDate))) set(`${p}.issueDate`, "Enter a valid date.");
        else if (today && text(c.issueDate) > today) set(`${p}.issueDate`, "Issue date can't be in the future.");
        else if (text(c.issueDate) < "1950-01-01") set(`${p}.issueDate`, "Check the date: before 1950.");
      }
      if (has(c.validUntil)) {
        if (!isRealDate(text(c.validUntil))) set(`${p}.validUntil`, "Enter a valid date.");
        else if (isRealDate(text(c.issueDate)) && text(c.validUntil) < text(c.issueDate)) set(`${p}.validUntil`, "Valid until can't be before the issue date.");
      }
      set(`${p}.number`, checkAs("docNumber", text(c.number), "Certificate number") || lengthError(c.number, LIMITS.certificateNumber, "Certificate number"));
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

const yearOrNull = (value) => (/^\d{4}$/.test(text(value)) ? Number(text(value)) : null);

export const normaliseBackground = (background = {}) => {
  const isFresher = background.isFresher === true;
  const educationNotApplicable = background.educationNotApplicable === true;
  return {
    educationNotApplicable,
    education: (educationNotApplicable ? [] : list(background.education))
      .filter((q) => !blankQualification(q))
      .map((q) => ({
        level: text(q.level),
        // High School and Intermediate have no course field: the level's
        // name is kept as the course.
        course: text(q.course) || (fieldsForLevel(q.level).some(([k]) => k === "course") ? "" : levelLabel(q.level)),
        stream: q.level === "Higher Education" && STREAMS.includes(text(q.stream)) ? text(q.stream) : "",
        fromYear: q.level === "Post Doctorate" ? yearOrNull(q.fromYear) : null,
        specialization: text(q.specialization),
        institution: text(q.institution),
        boardOrUniversity: text(q.boardOrUniversity),
        passingYear: has(q.passingYear) ? Number(text(q.passingYear)) : null,
        marksType: has(q.marks) ? q.marksType : "",
        marks: has(q.marks) ? Number(text(q.marks)) : null,
        rollNumber: text(q.rollNumber).toUpperCase(),
        certificate: docId(q.certificate),
      })),
    certifications: list(background.certifications)
      .filter((c) => !blankCertification(c))
      .map((c) => ({
        name: text(c.name),
        issuedBy: text(c.issuedBy),
        issueDate: text(c.issueDate),
        validUntil: text(c.validUntil),
        number: text(c.number).toUpperCase(),
        file: docId(c.file),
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

// Entries per education tab: { [level]: [{ entry, index }] } with the
// index into background.education; entries without a known level under "".
export const educationByLevel = (education = []) => {
  const out = Object.fromEntries([...QUALIFICATION_LEVELS, ""].map((level) => [level, []]));
  list(education).forEach((entry, index) => {
    const level = QUALIFICATION_LEVELS.includes(entry?.level) ? entry.level : "";
    out[level].push({ entry, index });
  });
  return out;
};

// A stored background back into form entries (two contact and reference
// slots always shown).
export const backgroundToForm = (stored = {}) => {
  const pad = (items, empty, n) => [...items, ...Array.from({ length: Math.max(0, n - items.length) }, empty)].slice(0, n);
  return {
    educationNotApplicable: stored.educationNotApplicable === true,
    // An entry saved without a level gets one from its course when that is
    // clear; otherwise it keeps "" and waits for HR to choose.
    education: list(stored.education).map((q) => ({ ...emptyQualification(), ...q, level: q.level || guessLevel(q.course), passingYear: q.passingYear ?? "", fromYear: q.fromYear ?? "", stream: q.stream || "", marks: q.marks ?? "", marksType: q.marksType || "percentage" })),
    certifications: list(stored.certifications).map((c) => ({ ...emptyCertification(), ...c })),
    emergencyContacts: pad(list(stored.emergencyContacts).map((c) => ({ ...emptyContact(), ...c })), emptyContact, 2),
    isFresher: stored.isFresher === true,
    employmentHistory: list(stored.employmentHistory).map((e) => ({ ...emptyEmployer(), ...e })),
    references: pad(list(stored.references).map((r) => ({ ...emptyReference(), ...r })), emptyReference, 2),
  };
};
