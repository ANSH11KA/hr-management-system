// Create employee: the form's shape, its 9 sections, what each needs, and
// the request it becomes. Pure (npm test runs it).
//
// Status per section:
//   not_started  nothing entered yet
//   attention    something entered, but a required item is missing or a
//                value is invalid
//   done         everything required is there and valid
// "Create employee" is enabled when no required section has missing items
// or errors (Education and Joining documents are optional).

import { panError } from "../ocr/panExtract.js";
import { accountNumberError, ifscError, micrError } from "../ocr/chequeExtract.js";

export const SECTIONS = Object.freeze([
  { key: "personal", tab: "Personal", title: "Personal details", required: true },
  { key: "identity", tab: "Identity", title: "Identity (Aadhaar and PAN)", required: true },
  { key: "contact", tab: "Contact & address", title: "Contact and address", required: true },
  { key: "job", tab: "Job & employment", title: "Job and employment", required: true },
  { key: "bank", tab: "Bank & statutory", title: "Bank and statutory", required: true },
  { key: "education", tab: "Education & experience", title: "Education and experience", required: false },
  { key: "documents", tab: "Joining documents", title: "Joining documents", required: false },
  { key: "login", tab: "Login & attendance", title: "Login and attendance", required: true },
  { key: "review", tab: "Review & create", title: "Review and create", required: false },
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
export const DOCUMENT_TYPES = [
  "Resume",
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
export const emptyEducation = () => ({ qualification: "", institution: "", boardOrUniversity: "", specialization: "", passingYear: "", marks: "" });

export const emptyForm = () => ({
  personal: { firstName: "", middleName: "", lastName: "", dateOfBirth: "", gender: "", maritalStatus: "", bloodGroup: "", nationality: "Indian", fatherName: "" },
  identity: { aadhaarLast4: "", aadhaarSource: "", panNumber: "" },
  // What the documents said (for the cross-check badges), whether applied or not.
  reads: { aadhaar: null, pan: null, cheque: null, branch: null },
  contact: {
    phone: "",
    alternatePhone: "",
    personalEmail: "",
    current: emptyAddress(),
    permanentSame: true,
    permanent: emptyAddress(),
    emergency: { name: "", relationship: "", phone: "" },
  },
  job: { employeeId: "", company: "", department: "", designation: "", joiningDate: "", employmentType: "Full-time", probationMonths: "", manager: "", workLocation: "", salary: "" },
  bank: { accountHolderName: "", accountNumber: "", confirmAccountNumber: "", ifscCode: "", bankName: "", branchName: "", micr: "", accountType: "Savings" },
  statutory: { pfApplicable: false, uan: "", pfNumber: "", esicApplicable: false, esicNumber: "" },
  education: { notApplicable: false, items: [], previous: { companyName: "", designation: "", experienceYears: "" } },
  login: { email: "", role: "employee" },
  attendance: { mode: "web", deviceUserId: "", consentGiven: false, consentDate: "", consentMethod: "" },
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
  form.education.items = Array.isArray(data.education?.items) ? data.education.items.map((item) => ({ ...emptyEducation(), ...item })) : [];
  return form;
};

// --------------------------------------------------
// Validation
// --------------------------------------------------

const text = (value) => String(value ?? "").trim();
const has = (value) => text(value) !== "";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE = /^[6-9]\d{9}$/;
const digits = (value) => text(value).replace(/\D/g, "");

const ageOn = (dob, today) => {
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
};

// Each returns { missing: [label], errors: { path: message }, filled }.
const result = (missing, errors, filled) => ({ missing, errors, filled });

const checkPersonal = ({ personal }, { today }) => {
  const missing = [];
  const errors = {};
  if (!has(personal.firstName)) missing.push("First name");
  if (!has(personal.lastName)) missing.push("Last name");
  if (!has(personal.dateOfBirth)) missing.push("Date of birth");
  else if (today && personal.dateOfBirth > today) errors["personal.dateOfBirth"] = "Date of birth can't be in the future.";
  else if (today && ageOn(personal.dateOfBirth, today) < 18) errors["personal.dateOfBirth"] = "The employee must be at least 18.";
  if (!has(personal.gender)) missing.push("Gender");
  const filled = ["firstName", "middleName", "lastName", "dateOfBirth", "gender", "maritalStatus", "bloodGroup", "fatherName"].some((key) => has(personal[key]));
  return result(missing, errors, filled);
};

const checkIdentity = ({ identity }) => {
  const missing = [];
  const errors = {};
  if (!has(identity.aadhaarLast4)) missing.push("Aadhaar (last 4 digits)");
  else if (!/^\d{4}$/.test(text(identity.aadhaarLast4))) errors["identity.aadhaarLast4"] = "Enter the last 4 digits only.";
  if (!has(identity.panNumber)) missing.push("PAN");
  else if (panError(text(identity.panNumber).toUpperCase())) errors["identity.panNumber"] = panError(text(identity.panNumber).toUpperCase());
  return result(missing, errors, has(identity.aadhaarLast4) || has(identity.panNumber));
};

const addressMissing = (address, label) => {
  const missing = [];
  if (!/^\d{6}$/.test(text(address.pin))) missing.push(`${label}: PIN code`);
  if (!has(address.line1)) missing.push(`${label}: address line 1`);
  if (!has(address.city)) missing.push(`${label}: city`);
  if (!has(address.state)) missing.push(`${label}: state`);
  return missing;
};

const checkContact = ({ contact }) => {
  const missing = [];
  const errors = {};
  if (!has(contact.phone)) missing.push("Mobile number");
  else if (!MOBILE.test(digits(contact.phone).slice(-10)) || digits(contact.phone).length > 12) errors["contact.phone"] = "Enter a 10-digit Indian mobile number.";
  if (has(contact.alternatePhone) && !MOBILE.test(digits(contact.alternatePhone).slice(-10))) errors["contact.alternatePhone"] = "Enter a 10-digit mobile number.";
  if (has(contact.personalEmail) && !EMAIL.test(text(contact.personalEmail))) errors["contact.personalEmail"] = "Enter a valid email address.";
  missing.push(...addressMissing(contact.current, "Current address"));
  if (!contact.permanentSame) missing.push(...addressMissing(contact.permanent, "Permanent address"));
  if (has(contact.emergency.phone) && !MOBILE.test(digits(contact.emergency.phone).slice(-10))) errors["contact.emergency.phone"] = "Enter a 10-digit mobile number.";
  const filled = has(contact.phone) || has(contact.personalEmail) || has(contact.current.pin) || has(contact.current.line1) || has(contact.emergency.name);
  return result(missing, errors, filled);
};

const checkJob = ({ job }) => {
  const missing = [];
  const errors = {};
  if (!has(job.employeeId)) missing.push("Employee ID");
  else if (!/^[A-Za-z0-9_-]{1,30}$/.test(text(job.employeeId))) errors["job.employeeId"] = "Use letters, digits, - or _ (up to 30).";
  if (!has(job.department)) missing.push("Department");
  if (!has(job.joiningDate)) missing.push("Date of joining");
  if (!has(job.employmentType)) missing.push("Employment type");
  if (has(job.probationMonths) && !/^(\d|1\d|2[0-4])$/.test(text(job.probationMonths))) errors["job.probationMonths"] = "0 to 24 months.";
  if (has(job.salary) && !(Number(job.salary) >= 0)) errors["job.salary"] = "Enter an amount.";
  const filled = ["employeeId", "company", "department", "designation", "joiningDate", "manager", "workLocation", "salary"].some((key) => has(job[key]));
  return result(missing, errors, filled);
};

const checkBank = ({ bank, statutory }) => {
  const missing = [];
  const errors = {};
  if (!has(bank.accountHolderName)) missing.push("Account holder name");
  if (!has(bank.accountNumber)) missing.push("Account number");
  else if (accountNumberError(digits(bank.accountNumber))) errors["bank.accountNumber"] = accountNumberError(digits(bank.accountNumber));
  if (has(bank.accountNumber) && !has(bank.confirmAccountNumber)) missing.push("Account number (typed again to confirm)");
  else if (has(bank.confirmAccountNumber) && digits(bank.confirmAccountNumber) !== digits(bank.accountNumber)) errors["bank.confirmAccountNumber"] = "The account numbers don't match.";
  if (!has(bank.ifscCode)) missing.push("IFSC");
  else if (ifscError(text(bank.ifscCode).toUpperCase())) errors["bank.ifscCode"] = ifscError(text(bank.ifscCode).toUpperCase());
  if (has(bank.micr) && micrError(text(bank.micr))) errors["bank.micr"] = micrError(text(bank.micr));
  if (has(statutory.uan) && !/^\d{12}$/.test(digits(statutory.uan))) errors["statutory.uan"] = "UAN must be 12 digits.";
  if (has(statutory.esicNumber) && !/^(\d{10}|\d{17})$/.test(digits(statutory.esicNumber))) errors["statutory.esicNumber"] = "ESIC number must be 10 or 17 digits.";
  const filled = ["accountHolderName", "accountNumber", "ifscCode", "micr"].some((key) => has(bank[key])) || has(statutory.uan) || has(statutory.esicNumber);
  return result(missing, errors, filled);
};

const checkEducation = ({ education }, { today }) => {
  const errors = {};
  const missing = [];
  const year = Number((today || "").slice(0, 4)) || 2100;
  education.items.forEach((item, index) => {
    if (!has(item.qualification)) missing.push(`Qualification ${index + 1}: name`);
    if (has(item.passingYear) && !(Number(item.passingYear) >= 1950 && Number(item.passingYear) <= year + 1)) {
      errors[`education.items.${index}.passingYear`] = "Enter a year from 1950.";
    }
  });
  const experience = text(education.previous.experienceYears);
  if (experience && !(Number(experience) >= 0 && Number(experience) <= 60)) errors["education.previous.experienceYears"] = "0 to 60 years.";
  const filled = education.notApplicable || education.items.length > 0 || has(education.previous.companyName);
  return result(missing, errors, filled);
};

const checkDocuments = (form, { files = [] }) => {
  const missing = [];
  files.forEach((file, index) => {
    if (!file.type) missing.push(`Document ${index + 1}: type`);
  });
  return result(missing, {}, files.length > 0);
};

const usesBiometric = (mode) => mode === "biometric" || mode === "web_and_biometric";

const checkLogin = ({ login, attendance }, { today }) => {
  const missing = [];
  const errors = {};
  if (!has(login.email)) missing.push("Login email");
  else if (!EMAIL.test(text(login.email))) errors["login.email"] = "Enter a valid email address.";
  if (usesBiometric(attendance.mode)) {
    if (!attendance.consentGiven) missing.push("Biometric consent");
    if (!has(attendance.consentDate)) missing.push("Date consent was given");
    else if (today && attendance.consentDate > today) errors["attendance.consentDate"] = "Consent can't be dated in the future.";
    if (!has(attendance.consentMethod)) missing.push("How consent was given");
    if (has(attendance.deviceUserId) && !/^[A-Za-z0-9-]{1,32}$/.test(text(attendance.deviceUserId))) errors["attendance.deviceUserId"] = "Letters, digits or dashes (up to 32).";
  }
  return result(missing, errors, has(login.email) || attendance.mode !== "web");
};

const CHECKS = {
  personal: checkPersonal,
  identity: checkIdentity,
  contact: checkContact,
  job: checkJob,
  bank: checkBank,
  education: checkEducation,
  documents: checkDocuments,
  login: checkLogin,
};

// ctx: { today: "YYYY-MM-DD", files: [{ type }] }
export const checkSection = (form, key, ctx = {}) => CHECKS[key]?.(form, ctx) || result([], {}, false);

export const sectionStatus = (form, key, ctx = {}) => {
  if (key === "review") {
    const blocking = SECTIONS.filter((section) => section.key !== "review").some((section) => {
      const check = checkSection(form, section.key, ctx);
      return Object.keys(check.errors).length || (section.required && check.missing.length);
    });
    return blocking ? "attention" : "done";
  }
  const check = checkSection(form, key, ctx);
  if (!check.filled && !Object.keys(check.errors).length) return "not_started";
  return check.missing.length || Object.keys(check.errors).length ? "attention" : "done";
};

export const allStatuses = (form, ctx = {}) => Object.fromEntries(SECTION_KEYS.map((key) => [key, sectionStatus(form, key, ctx)]));

// What still blocks "Create employee": [{ section, items }]
export const blockingItems = (form, ctx = {}) =>
  SECTIONS.filter((section) => section.key !== "review")
    .map((section) => {
      const check = checkSection(form, section.key, ctx);
      const items = [...(section.required || check.filled ? check.missing : []), ...Object.values(check.errors)];
      return { section: section.key, title: section.title, items };
    })
    .filter((entry) => entry.items.length);

export const canCreate = (form, ctx = {}) => blockingItems(form, ctx).length === 0;

// --------------------------------------------------
// Request
// --------------------------------------------------

const toStoredAddress = (address) => ({
  pincode: text(address.pin),
  country: text(address.country) || "India",
  state: text(address.state),
  district: text(address.district),
  locality: text(address.locality),
  city: text(address.city),
  addressLine: text(address.line1),
  addressLine2: text(address.line2),
});

// The JSON parts of POST /employees (the page adds files as multipart).
export const toCreatePayload = (form, { draftId = null } = {}) => {
  const { personal, identity, contact, job, bank, statutory, education, login, attendance } = form;
  const usesMachine = usesBiometric(attendance.mode);
  return {
    email: text(login.email).toLowerCase(),
    role: login.role === "manager" ? "manager" : "employee",
    employeeId: text(job.employeeId),
    phone: digits(contact.phone).slice(-10),
    department: text(job.department),
    designation: text(job.designation),
    joiningDate: text(job.joiningDate),
    employmentType: job.employmentType,
    probationMonths: text(job.probationMonths),
    manager: text(job.manager),
    workLocation: text(job.workLocation),
    salary: text(job.salary),
    company: text(job.company),
    personal: {
      firstName: text(personal.firstName),
      middleName: text(personal.middleName),
      lastName: text(personal.lastName),
      dateOfBirth: text(personal.dateOfBirth),
      gender: text(personal.gender),
      maritalStatus: text(personal.maritalStatus),
      bloodGroup: text(personal.bloodGroup),
      nationality: text(personal.nationality) || "Indian",
      fatherName: text(personal.fatherName),
      panNumber: text(identity.panNumber).toUpperCase(),
      aadhaarLast4: text(identity.aadhaarLast4),
    },
    contact: {
      personalEmail: text(contact.personalEmail).toLowerCase(),
      alternatePhone: digits(contact.alternatePhone).slice(-10),
      currentAddress: toStoredAddress(contact.current),
      permanentAddress: toStoredAddress(contact.permanentSame ? contact.current : contact.permanent),
    },
    emergencyContact: {
      name: text(contact.emergency.name),
      relationship: text(contact.emergency.relationship),
      phone: digits(contact.emergency.phone).slice(-10),
    },
    bank: {
      accountHolderName: text(bank.accountHolderName),
      bankName: text(bank.bankName),
      branchName: text(bank.branchName),
      accountNumber: digits(bank.accountNumber),
      ifscCode: text(bank.ifscCode).toUpperCase(),
      accountType: bank.accountType,
      micr: text(bank.micr),
    },
    statutory: {
      pfApplicable: Boolean(statutory.pfApplicable),
      uan: digits(statutory.uan),
      pfNumber: text(statutory.pfNumber).toUpperCase(),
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
    educationNotApplicable: Boolean(education.notApplicable),
    education: education.notApplicable
      ? []
      : education.items
          .filter((item) => has(item.qualification))
          .map((item) => ({ ...item, passingYear: has(item.passingYear) ? Number(item.passingYear) : undefined })),
    previousEmployment: {
      companyName: text(education.previous.companyName),
      designation: text(education.previous.designation),
      experienceYears: Number(education.previous.experienceYears) || 0,
    },
    ...(draftId ? { draftId } : {}),
  };
};

// The draft body: the form without the account-number confirmation (the
// server drops it too).
export const toDraftData = (form) => {
  const { bank, ...rest } = form;
  const { confirmAccountNumber: _confirm, ...bankRest } = bank;
  return { ...rest, bank: bankRest };
};
