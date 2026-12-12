// Create employee: the form's shape, its sections, every field with its
// rule (shared with the server: src/shared/fieldRules.js), what blocks
// creating, and the request it becomes. Pure (npm test runs it).
//
// Section status:
//   not_started  nothing entered yet
//   attention    something entered, but a required item is missing or a
//                value is invalid
//   done         everything required is there and valid
// "Create employee" is enabled when nothing required is missing and no
// value is invalid. Document checks (autoVerify.js) are listed on Review
// but don't block on their own.

import { RULES } from "../../../shared/fieldRules.js";
import { checkBackground, emptyBackground, emptyCertification, emptyContact, emptyQualification, emptyReference, fieldsForLevel, levelLabel } from "../../../shared/employeeBackground.js";

export const SECTIONS = Object.freeze([
  { key: "identity", tab: "Identity", title: "Identity documents", required: true },
  { key: "personal", tab: "Personal", title: "Personal details", required: true },
  { key: "contact", tab: "Contact", title: "Contact and address", required: true },
  { key: "job", tab: "Job", title: "Job and employment", required: true },
  { key: "bank", tab: "Bank", title: "Bank and statutory", required: true },
  { key: "education", tab: "Education", title: "Education", required: false },
  { key: "experience", tab: "Experience", title: "Previous employment and references", required: true },
  { key: "documents", tab: "Documents", title: "Joining documents", required: false },
  { key: "login", tab: "Access", title: "Access and attendance", required: true },
  { key: "review", tab: "Review", title: "Review and create", required: false },
]);

export const SECTION_KEYS = SECTIONS.map((section) => section.key);

export const GENDERS = ["Female", "Male", "Transgender", "Prefer not to say"];
export const MARITAL_STATUSES = ["Single", "Married", "Divorced", "Widowed"];
export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
export const EMPLOYMENT_TYPES = ["Full-time", "Part-time", "Contract", "Intern", "Temporary"];
export const ACCOUNT_TYPES = ["Savings", "Current", "Salary"];
export const ATTENDANCE_MODES = [
  { value: "web", label: "Web / mobile check-in" },
  { value: "biometric", label: "Biometric machine only" },
  { value: "web_and_biometric", label: "Both" },
];
export const CONSENT_METHODS = [
  { value: "signed_form", label: "Signed consent form" },
  { value: "digital", label: "Digital consent (e-sign / portal)" },
];
// The resume has its own tab (Education, Resume).
export const DOCUMENT_TYPES = [
  "Offer Letter",
  "Joining Letter",
  "Employment Agreement",
  "PAN Card",
  "Aadhaar Card (Masked)",
  "Cancelled Cheque",
  "Address Proof",
  "Passport",
  "Voter ID",
  "10th Certificate",
  "12th Certificate",
  "Diploma Certificate",
  "Degree Certificate",
  "Relieving Letter",
  "Payslip",
  "Photograph",
  "Other",
];

export const emptyAddress = () => ({ pin: "", country: "India", state: "", district: "", locality: "", city: "", line1: "", line2: "" });

// Entries of the background sections carry a uid on the page (React keys,
// and the certificate / letter file chosen for them); the server ignores it.
let uidCounter = 0;
export const newUid = () => `e${Date.now().toString(36)}${(uidCounter++).toString(36)}`;
export const withUid = (entry) => (entry?.uid ? entry : { ...entry, uid: newUid() });

export const emptyForm = () => ({
  identity: { aadhaarLast4: "", aadhaarSource: "", panNumber: "", passportNumber: "", voterId: "", drivingLicence: "" },
  personal: { firstName: "", middleName: "", lastName: "", dateOfBirth: "", gender: "", maritalStatus: "", bloodGroup: "", nationality: "Indian", fatherName: "" },
  contact: {
    phone: "",
    alternatePhone: "",
    personalEmail: "",
    current: emptyAddress(),
    permanentSame: true,
    permanent: emptyAddress(),
  },
  job: {
    employeeId: "",
    company: "",
    department: "",
    designation: "",
    joiningDate: "",
    employmentType: "Full-time",
    probationMonths: "",
    noticeDays: "",
    manager: "",
    managerName: "",
    workLocation: "",
    annualCtc: "",
  },
  bank: { accountHolderName: "", accountNumber: "", confirmAccountNumber: "", ifscCode: "", bankName: "", branchName: "", micr: "", accountType: "Savings" },
  statutory: { pfApplicable: false, uan: "", pfNumber: "", esicApplicable: false, esicNumber: "" },
  // Education, two emergency contacts, fresher, previous employers and two
  // references (shared/employeeBackground.js has the checks).
  background: emptyBackground(),
  login: { email: "", role: "employee" },
  attendance: { mode: "web", deviceUserId: "", consentGiven: false, consentDate: "", consentMethod: "" },
  // What the documents said (autoVerify.js). Never a full Aadhaar number.
  reads: { aadhaar: null, pan: null, cheque: null, branch: null },
  // path -> { source, value }: filled from documents and verified.
  verified: {},
  // path -> true: typed or changed by HR; documents never overwrite it.
  manual: {},
  // [{ field, action, source, at }]: verification marks removed by edits,
  // values chosen between documents. Sent with the employee.
  audit: [],
});

// A saved draft back into a full form (missing keys take defaults).
export const formFromDraft = (data = {}) => {
  const base = emptyForm();
  const merge = (target, source) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) return target;
    const out = { ...target };
    for (const [key, value] of Object.entries(source)) {
      if (!(key in target)) continue;
      out[key] = target[key] && typeof target[key] === "object" && !Array.isArray(target[key]) ? merge(target[key], value) : value;
    }
    return out;
  };
  const form = merge(base, data);
  form.reads = { ...base.reads, ...(data.reads || {}) };
  form.verified = data.verified && typeof data.verified === "object" ? { ...data.verified } : {};
  form.manual = data.manual && typeof data.manual === "object" ? { ...data.manual } : {};
  form.audit = Array.isArray(data.audit) ? data.audit.slice(-200) : [];
  form.background = backgroundFromDraft(data);
  return form;
};

// The background of a draft, with entries given a uid and the two
// contact and reference slots. Drafts saved before keep what they had:
// qualifications, the one emergency contact and the last company.
const backgroundFromDraft = (data) => {
  const bg = data.background && typeof data.background === "object" ? data.background : null;
  const list = (value) => (Array.isArray(value) ? value : []);
  const pad = (items, empty) => [...items, empty(), empty()].slice(0, 2);
  if (bg) {
    return {
      educationNotApplicable: bg.educationNotApplicable === true,
      education: list(bg.education).map((q) => withUid({ ...emptyQualification(), ...q, certificate: null })),
      certifications: list(bg.certifications).map((c) => withUid({ ...emptyCertification(), ...c, file: null })),
      emergencyContacts: pad(list(bg.emergencyContacts).map((c) => ({ ...emptyContact(), ...c })), emptyContact),
      isFresher: bg.isFresher === true,
      employmentHistory: list(bg.employmentHistory).map((e) => withUid({ company: "", designation: "", fromDate: "", toDate: "", reasonForLeaving: "", ...e, experienceLetter: null })),
      references: pad(list(bg.references).map((r) => ({ ...emptyReference(), ...r })), emptyReference),
    };
  }
  const out = emptyBackground();
  out.education = list(data.education?.items).map((q) =>
    withUid({ ...emptyQualification(), course: q.qualification || "", specialization: q.specialization || "", institution: q.institution || "", boardOrUniversity: q.boardOrUniversity || "", passingYear: q.passingYear || "", marks: q.marks || "" })
  );
  const old = data.contact?.emergency;
  if (old && (old.name || old.phone)) out.emergencyContacts[0] = { ...emptyContact(), name: old.name || "", phone: old.phone || "" };
  const prev = data.education?.previous;
  if (prev?.companyName) out.employmentHistory = [withUid({ company: prev.companyName, designation: prev.designation || "", fromDate: "", toDate: "", reasonForLeaving: "", experienceLetter: null })];
  return out;
};

// --------------------------------------------------
// Paths
// --------------------------------------------------

export const getIn = (source, path) => path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), source);

export const setIn = (source, path, value) => {
  const [head, ...rest] = path.split(".");
  if (Array.isArray(source)) {
    const copy = source.slice();
    copy[Number(head)] = rest.length ? setIn(source[Number(head)] ?? {}, rest.join("."), value) : value;
    return copy;
  }
  if (rest.length === 0) return { ...source, [head]: value };
  return { ...source, [head]: setIn(source?.[head] ?? {}, rest.join("."), value) };
};

// The id of a field's input (Review links to it).
export const fieldId = (path) => `f-${path.replace(/\./g, "-")}`;

// --------------------------------------------------
// Fields
// --------------------------------------------------

const text = (value) => String(value ?? "").trim();
const has = (value) => text(value) !== "";
const usesBiometric = (mode) => mode === "biometric" || mode === "web_and_biometric";

// { path, label, section, rule?, required?, check?(value, form, ctx) }
const field = (section, path, label, rule, required = false, extra = {}) => ({ section, path, label, rule, required, ...extra });

// Address place fields: names from the PIN directory (ctx.placeNames, upper
// case, from <AddressFields onDirectoryNames>) are accepted as they are,
// as on the server (placeCheck.js); a few contain digits ("R K Puram
// Sect12"). <AddressFields> cleans what is typed, so input isn't cleaned again.
const DIRECTORY_PLACE = { directoryPlace: true };

const address = (section, prefix, title, required) => [
  field(section, `${prefix}.pin`, `${title}: PIN code`, "pin", required),
  field(section, `${prefix}.line1`, `${title}: address line 1`, "address", required),
  field(section, `${prefix}.line2`, `${title}: address line 2`, "address"),
  field(section, `${prefix}.locality`, `${title}: locality`, "place", false, DIRECTORY_PLACE),
  field(section, `${prefix}.city`, `${title}: city`, "place", required, DIRECTORY_PLACE),
  field(section, `${prefix}.district`, `${title}: district`, "place", false, DIRECTORY_PLACE),
  field(section, `${prefix}.state`, `${title}: state`, "place", required, DIRECTORY_PLACE),
];

const STATIC_FIELDS = [
  field("identity", "identity.aadhaarLast4", "Aadhaar (last 4 digits)", "aadhaar", true),
  field("identity", "identity.panNumber", "PAN", "pan", true),
  field("identity", "identity.passportNumber", "Passport number", "passport"),
  field("identity", "identity.voterId", "Voter ID", "voterId"),
  field("identity", "identity.drivingLicence", "Driving licence", "drivingLicence"),

  field("personal", "personal.firstName", "First name", "name", true),
  field("personal", "personal.middleName", "Middle name", "name"),
  field("personal", "personal.lastName", "Last name", "name", true),
  field("personal", "personal.fatherName", "Father's name", "name"),
  field("personal", "personal.dateOfBirth", "Date of birth", "dob", true),
  field("personal", "personal.gender", "Gender", null, true, { check: (v) => (GENDERS.includes(v) ? "" : "Choose a gender.") }),
  field("personal", "personal.nationality", "Nationality", "place"),

  field("contact", "contact.phone", "Mobile number", "mobile", true),
  field("contact", "contact.alternatePhone", "Alternate number", "mobile"),
  field("contact", "contact.personalEmail", "Personal email", "email"),
  ...address("contact", "contact.current", "Current address", true),

  field("job", "job.employeeId", "Employee ID", null, true, {
    check: (v) => (/^[A-Za-z0-9_-]{1,30}$/.test(text(v)) ? "" : "Employee ID: letters, digits, - or _ (up to 30)."),
  }),
  field("job", "job.joiningDate", "Date of joining", "doj", true),
  field("job", "job.employmentType", "Employment type", null, true),
  field("job", "job.department", "Department", null, true, {
    check: (v) => (text(v).length <= 80 ? "" : "Department must be at most 80 characters."),
  }),
  field("job", "job.designation", "Designation", null, false, {
    check: (v) => (text(v).length <= 80 ? "" : "Designation must be at most 80 characters."),
  }),
  field("job", "job.workLocation", "Work location", "place"),
  field("job", "job.probationMonths", "Probation (months)", "probation"),
  field("job", "job.noticeDays", "Notice period (days)", "notice"),
  field("job", "job.annualCtc", "Annual CTC (₹)", "ctc"),

  field("bank", "bank.accountHolderName", "Account holder name", "name", true),
  field("bank", "bank.accountNumber", "Account number", "accountNumber", true),
  field("bank", "bank.confirmAccountNumber", "Account number (typed again)", null, (form) => has(form.bank.accountNumber), {
    check: (v, form) => (text(v).replace(/\D/g, "") === text(form.bank.accountNumber).replace(/\D/g, "") ? "" : "The account numbers don't match."),
  }),
  field("bank", "bank.ifscCode", "IFSC", "ifsc", true),
  field("bank", "bank.micr", "MICR", "micr"),
  field("bank", "statutory.uan", "UAN", "uan"),
  field("bank", "statutory.pfNumber", "PF number", null, false, {
    check: (v) => (!has(v) || /^[A-Z]{5}\d{7}\d{3}\d{7}$/.test(text(v).toUpperCase().replace(/[\s/]/g, "")) ? "" : "PF number is 5 letters and 17 digits (e.g. MHBAN00000640000000125)."),
  }),
  field("bank", "statutory.esicNumber", "ESIC IP number", "esicIp"),

  field("login", "login.email", "Login email", "email", true),
  field("login", "attendance.consentGiven", "Biometric consent", null, (form) => usesBiometric(form.attendance.mode), {
    check: (v) => (v === true ? "" : "Record the employee's consent."),
  }),
  field("login", "attendance.consentDate", "Consent date", null, (form) => usesBiometric(form.attendance.mode), {
    check: (v, form, ctx) => (ctx.today && text(v) > ctx.today ? "Consent can't be dated in the future." : ""),
  }),
  field("login", "attendance.consentMethod", "How consent was given", null, (form) => usesBiometric(form.attendance.mode)),
  field("login", "attendance.deviceUserId", "Machine user ID", null, false, {
    check: (v) => (!has(v) || /^[A-Za-z0-9-]{1,32}$/.test(text(v)) ? "" : "Letters, digits or dashes (up to 32)."),
  }),
];

// Every field of this form (the permanent address depends on what was
// entered). The background sections are checked as a whole
// (backgroundProblems).
export const fieldsFor = (form) => {
  const fields = [...STATIC_FIELDS];
  if (!form.contact.permanentSame) fields.push(...address("contact", "contact.permanent", "Permanent address", true));
  return fields;
};

// --------------------------------------------------
// Background sections (education, emergency contacts, experience)
// --------------------------------------------------

const BACKGROUND_LABELS = {
  level: "level",
  stream: "stream",
  fromYear: "from year",
  issuedBy: "issued by",
  issueDate: "issue date",
  validUntil: "valid until",
  number: "number",
  file: "file",
  course: "course or degree",
  specialization: "specialisation",
  institution: "institution",
  boardOrUniversity: "board or university",
  passingYear: "year of passing",
  marksType: "marks type",
  marks: "marks",
  rollNumber: "roll number",
  name: "name",
  relation: "relation",
  relationOther: "relation",
  phone: "phone",
  email: "email",
  address: "address",
  company: "company",
  designation: "designation",
  fromDate: "from date",
  toDate: "to date",
  reasonForLeaving: "reason for leaving",
};
const LIST_LABELS = { education: "Qualification", certifications: "Certification", emergencyContacts: "Emergency contact", employmentHistory: "Employer", references: "Reference" };

// "education.0.passingYear" -> "Qualification 1: year of passing"; with
// the background, education entries are named by their tab: "Graduate 2:
// year of passing" (the second Graduate entry).
export const backgroundLabel = (path, background = null) => {
  const [list, n, key] = path.split(".");
  if (n === undefined) return { education: "Education", certifications: "Certifications", emergencyContacts: "Emergency contacts", employmentHistory: "Previous employment", references: "References" }[list] || list;
  const keyLabel = BACKGROUND_LABELS[key] || key;
  if (list === "education" && background) {
    const level = background.education?.[Number(n)]?.level;
    const label = levelLabel(level);
    if (label && level) {
      const position = background.education.slice(0, Number(n) + 1).filter((q) => q?.level === level).length;
      const field = fieldsForLevel(level).find(([k]) => k === key)?.[1];
      return `${label} ${position}: ${field ? field.toLowerCase() : keyLabel}`;
    }
  }
  return `${LIST_LABELS[list] || list} ${Number(n) + 1}: ${keyLabel}`;
};
export const backgroundSection = (path) => (path.startsWith("education") || path.startsWith("certifications") ? "education" : path.startsWith("emergencyContacts") ? "contact" : "experience");

// [{ section, path: "background.<path>", label, message, kind }]
export const backgroundProblems = (form, ctx = {}) =>
  Object.entries(checkBackground(form.background, { today: ctx.today || "", dob: text(form.personal.dateOfBirth), ownPhone: text(form.contact.phone) })).map(([path, message]) => ({
    section: backgroundSection(path),
    path: `background.${path}`,
    label: backgroundLabel(path, form.background),
    message,
    kind: /is required\.$|^Add the previous employer|^Choose the (level|relation)\.$/.test(message) ? "missing" : "error",
  }));

// The background part of the create request: the entries as typed
// (the server checks and normalises them; files are linked by index),
// without the page's uids and file placeholders.
export const backgroundPayload = (background) => {
  const strip = ({ uid, certificate, experienceLetter, file, ...rest }) => rest; // eslint-disable-line no-unused-vars
  return {
    educationNotApplicable: background.educationNotApplicable === true,
    education: background.educationNotApplicable ? [] : background.education.map(strip),
    certifications: (background.certifications || []).map(strip),
    emergencyContacts: background.emergencyContacts.map(strip),
    isFresher: background.isFresher === true,
    employmentHistory: background.isFresher ? [] : background.employmentHistory.map(strip),
    references: background.isFresher ? [] : background.references.map(strip),
  };
};

// The certificate, certification and letter files chosen on the page, as
// uploads with the entry each belongs to, and the resume (files.resume;
// a document of its own). files: { [uid | "resume"]: File }
export const RESUME_FILE_KEY = "resume";
export const backgroundUploads = (background, files = {}) => [
  ...(background.educationNotApplicable ? [] : background.education.map((q, i) => (files[q.uid] ? { file: files[q.uid], type: "Qualification Certificate", link: `education.${i}.certificate` } : null))),
  ...(background.certifications || []).map((c, i) => (files[c.uid] ? { file: files[c.uid], type: "Certification", link: `certifications.${i}.file` } : null)),
  files[RESUME_FILE_KEY] ? { file: files[RESUME_FILE_KEY], type: "Resume" } : null,
  ...(background.isFresher ? [] : background.employmentHistory.map((e, i) => (files[e.uid] ? { file: files[e.uid], type: "Experience Letter", link: `employmentHistory.${i}.experienceLetter` } : null))),
].filter(Boolean);

export const findField = (form, path) => fieldsFor(form).find((f) => f.path === path);

const requiredFor = (f, form) => (typeof f.required === "function" ? f.required(form) : f.required);
const isEmpty = (value) => value === undefined || value === null || value === false || text(value) === "";

// "" when fine; "<label> is required." when required and empty; else the
// rule's message.
export const fieldError = (f, form, ctx = {}) => {
  const value = getIn(form, f.path);
  if (isEmpty(value)) return requiredFor(f, form) ? `${f.label} is required.` : "";
  const ruleCtx = { ...ctx, dob: form.personal.dateOfBirth };
  const fromDirectory = f.directoryPlace && ctx.placeNames?.has(text(value).toUpperCase());
  if (f.rule && !fromDirectory) {
    const message = RULES[f.rule].check(value, ruleCtx);
    if (message) {
      const named = message.replace(/^(Name|This|Address) /, `${f.label.replace(/^.*: /, "")} `);
      return named.charAt(0).toUpperCase() + named.slice(1);
    }
  }
  return f.check ? f.check(value, form, ruleCtx) : "";
};

// What typing may leave in a field (blocks characters the rule forbids).
export const cleanInput = (f, value) => (f?.rule && !f.directoryPlace && typeof value === "string" ? RULES[f.rule].clean(value) : value);
export const inputProps = (f) => (f?.rule ? { maxLength: RULES[f.rule].maxLength, inputMode: RULES[f.rule].inputMode } : {});

// --------------------------------------------------
// Sections and Review
// --------------------------------------------------

// [{ section, path, label, message, kind: "missing" | "error" }]
export const problems = (form, ctx = {}) => {
  const list = [];
  for (const f of fieldsFor(form)) {
    const message = fieldError(f, form, ctx);
    if (message) list.push({ section: f.section, path: f.path, label: f.label, message, kind: isEmpty(getIn(form, f.path)) ? "missing" : "error" });
  }
  list.push(...backgroundProblems(form, ctx));
  (ctx.files || []).forEach((file, i) => {
    if (!file.type) list.push({ section: "documents", path: `documents.${i}`, label: `Document ${i + 1}`, message: "Choose a document type.", kind: "missing" });
  });
  return list;
};

const touchedSection = (form, key, ctx) => {
  if (key === "documents") return (ctx.files || []).length > 0;
  const bg = form.background;
  if (key === "education") return bg.educationNotApplicable === true || bg.education.length > 0 || (bg.certifications || []).length > 0;
  if (key === "experience") return bg.isFresher || bg.employmentHistory.length > 0 || bg.references.some((r) => Object.entries(r).some(([k, v]) => k !== "uid" && has(v)));
  if (key === "contact" && bg.emergencyContacts.some((c) => Object.values(c).some(has))) return true;
  if (key === "login" && form.attendance.mode !== "web") return true;
  return fieldsFor(form).some((f) => f.section === key && !isEmpty(getIn(form, f.path)) && !(f.path === "personal.nationality" && getIn(form, f.path) === "Indian") && f.path !== "job.employmentType");
};

export const sectionStatus = (form, key, ctx = {}) => {
  const list = problems(form, ctx);
  if (key === "review") return list.length ? "attention" : "done";
  const mine = list.filter((p) => p.section === key);
  if (!touchedSection(form, key, ctx)) return mine.some((p) => p.kind === "error") ? "attention" : "not_started";
  return mine.length ? "attention" : "done";
};

export const allStatuses = (form, ctx = {}) => Object.fromEntries(SECTION_KEYS.map((key) => [key, sectionStatus(form, key, ctx)]));

export const canCreate = (form, ctx = {}) => problems(form, ctx).length === 0;

// --------------------------------------------------
// Request
// --------------------------------------------------

const digits = (value) => text(value).replace(/\D/g, "");
const norm = (rule, value) => (has(value) ? RULES[rule].normalize(value) : "");

const toStoredAddress = (a) => ({
  pincode: digits(a.pin),
  country: text(a.country) || "India",
  state: norm("place", a.state),
  district: norm("place", a.district),
  locality: norm("place", a.locality),
  city: norm("place", a.city),
  addressLine: norm("address", a.line1),
  addressLine2: norm("address", a.line2),
});

// The JSON parts of POST /employees (the page adds files as multipart).
export const toCreatePayload = (form, { draftId = null } = {}) => {
  const { personal, identity, contact, job, bank, statutory, background, login, attendance } = form;
  const usesMachine = usesBiometric(attendance.mode);
  return {
    email: norm("email", login.email),
    role: login.role === "manager" ? "manager" : "employee",
    employeeId: text(job.employeeId),
    phone: digits(contact.phone),
    department: text(job.department),
    designation: text(job.designation),
    joiningDate: text(job.joiningDate),
    employmentType: job.employmentType,
    probationMonths: text(job.probationMonths),
    noticePeriodDays: text(job.noticeDays),
    annualCtc: text(job.annualCtc),
    manager: text(job.manager),
    workLocation: norm("place", job.workLocation),
    company: text(job.company),
    personal: {
      firstName: norm("name", personal.firstName),
      middleName: norm("name", personal.middleName),
      lastName: norm("name", personal.lastName),
      dateOfBirth: text(personal.dateOfBirth),
      gender: text(personal.gender),
      maritalStatus: text(personal.maritalStatus),
      bloodGroup: text(personal.bloodGroup),
      nationality: norm("place", personal.nationality) || "Indian",
      fatherName: norm("name", personal.fatherName),
      panNumber: norm("pan", identity.panNumber),
      aadhaarLast4: text(identity.aadhaarLast4).replace(/[\s-]/g, "").slice(-4),
      passportNumber: norm("passport", identity.passportNumber),
      voterIdNumber: norm("voterId", identity.voterId),
      drivingLicenceNumber: norm("drivingLicence", identity.drivingLicence),
    },
    contact: {
      personalEmail: norm("email", contact.personalEmail),
      alternatePhone: digits(contact.alternatePhone),
      currentAddress: toStoredAddress(contact.current),
      permanentAddress: toStoredAddress(contact.permanentSame ? contact.current : contact.permanent),
    },
    bank: {
      accountHolderName: norm("name", bank.accountHolderName),
      bankName: text(bank.bankName),
      branchName: text(bank.branchName),
      accountNumber: digits(bank.accountNumber),
      ifscCode: norm("ifsc", bank.ifscCode),
      accountType: bank.accountType,
      micr: digits(bank.micr),
    },
    statutory: {
      pfApplicable: Boolean(statutory.pfApplicable),
      uan: digits(statutory.uan),
      pfNumber: text(statutory.pfNumber).toUpperCase().replace(/[\s/]/g, ""),
      esicApplicable: Boolean(statutory.esicApplicable),
      esicNumber: digits(statutory.esicNumber),
    },
    attendance: {
      mode: attendance.mode,
      deviceUserId: usesMachine ? text(attendance.deviceUserId) : "",
      biometricConsent: usesMachine
        ? { given: Boolean(attendance.consentGiven), date: text(attendance.consentDate), method: attendance.consentMethod }
        : { given: false },
    },
    background: backgroundPayload(background),
    // Which fields documents verified, and HR's changes to them: field
    // names and sources only, no values.
    verification: {
      verified: Object.entries(form.verified || {})
        .filter(([path, mark]) => text(getIn(form, path)) === text(mark.value))
        .map(([path, mark]) => ({ field: path, source: mark.source })),
      audit: (form.audit || []).map(({ field: f, action, source, at }) => ({ field: f, action, source, at })),
    },
    ...(draftId ? { draftId } : {}),
  };
};

// The draft body: the form without the account-number confirmation (the
// server drops it too).
// The Aadhaar field keeps only what is safe to store: the last 4 digits
// (masked); anything else (a full number still being typed) is left out.
export const toDraftData = (form) => {
  const bank = { ...form.bank };
  delete bank.confirmAccountNumber;
  const aadhaar = text(form.identity.aadhaarLast4).replace(/[\s-]/g, "");
  const safe = /^\d{4}$/.test(aadhaar) || /^[Xx*]{8}\d{4}$/.test(aadhaar) ? `XXXX XXXX ${aadhaar.slice(-4)}` : "";
  return { ...form, bank, identity: { ...form.identity, aadhaarLast4: safe } };
};
