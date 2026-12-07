import { useEffect, useMemo, useState } from "react";
import { recognizeImage } from "../utils/ocr";
import {
  Plus,
  Search,
  Pencil,
  UserX,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  X,
  Trash2,
  Users,
  UserMinus,
  Clock,
  Eye,
  BriefcaseBusiness,
  Mail,
  Phone,
  MapPin,
  Building2,
  GraduationCap,
  CreditCard,
  ShieldCheck,
  Upload,
  FileText,
  UserRound,
  Filter,
  RotateCcw,
  Save,
  LoaderCircle,
  LayoutGrid,
  List,
  ScanText,
  ImagePlus,
  CheckCircle2,
  Download,
  Award,
  CalendarClock,
  Link2,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import api, { errMsg } from "../api";
import StatusBadge from "../components/shared/StatusBadge";
import AddressFields from "../components/form/AddressFields";
import EmploymentLifecycle from "../components/employees/EmploymentLifecycle";
import EmployeeHistory from "../components/employees/EmployeeHistory";
import ExitClearance from "../components/employees/ExitClearance";
import {
  EMPLOYEE_ADDRESS_KEYS,
  storedKey,
  toAddressValue,
} from "../components/form/addressMapping";
import { useAuth } from "../hooks/useAuth";
import InviteLinkDialog from "../modules/employees/create/components/InviteLinkDialog";
import { aadhaarFieldValue, maskAadhaar, readAadhaarInput } from "../modules/employees/aadhaarInput";

// --------------------------------------------------
// CONSTANTS
// --------------------------------------------------

const emptyEducation = {
  level: "",
  qualification: "",
  institution: "",
  boardOrUniversity: "",
  specialization: "",
  startYear: "",
  passingYear: "",
  status: "Completed",
  gradeType: "Percentage",
  marks: "",
};

const EDUCATION_LEVELS = [
  {
    value: "secondary",
    label: "Secondary Education",
    rank: 1,
    hint: "Class 10 / SSC / Matriculation",
    qualifications: ["Class 10 / SSC / Matriculation", "ICSE", "CBSE Class 10"],
  },
  {
    value: "higher",
    label: "Higher Education",
    rank: 2,
    hint: "Class 12 / HSC / Intermediate",
    qualifications: ["Class 12 / HSC / Intermediate", "CBSE Class 12", "ISC"],
  },
  {
    value: "vocational",
    label: "Vocational Education",
    rank: 3,
    hint: "Diploma, ITI and skill courses",
    qualifications: ["Diploma", "Polytechnic Diploma", "ITI", "Certificate Course", "Skill Development Course"],
  },
  {
    value: "graduate",
    label: "Graduate",
    rank: 4,
    hint: "Bachelor's degree",
    qualifications: ["B.A.", "B.Sc.", "B.Com.", "B.Tech / B.E.", "BBA", "BCA", "LL.B.", "B.Pharm", "MBBS"],
  },
  {
    value: "postgraduate",
    label: "Post Graduate",
    rank: 5,
    hint: "Master's degree or PG diploma",
    qualifications: ["M.A.", "M.Sc.", "M.Com.", "M.Tech / M.E.", "MBA", "MCA", "LL.M.", "PG Diploma"],
  },
  {
    value: "doctorate",
    label: "Doctorate",
    rank: 6,
    hint: "Ph.D. and equivalent",
    qualifications: ["Ph.D.", "D.Sc.", "D.Litt.", "DBA"],
  },
  {
    value: "postdoctorate",
    label: "Post Doctorate",
    rank: 7,
    hint: "Post-doctoral research",
    qualifications: ["Post-Doctoral Fellowship", "Post-Doctoral Research"],
  },
];

const GRADE_TYPES = ["Percentage", "CGPA", "Grade", "Division"];
const EDUCATION_STATUS = ["Completed", "Pursuing"];

const getLevelMeta = value => EDUCATION_LEVELS.find(level => level.value === value);

const hasEducationContent = item =>
  [
    "level",
    "qualification",
    "institution",
    "boardOrUniversity",
    "specialization",
    "startYear",
    "passingYear",
    "marks",
  ].some(key => item?.[key] !== "" && item?.[key] != null);

// Old records have no "level"; guess it from the qualification text.
const inferEducationLevel = qualification => {
  const q = String(qualification || "").toLowerCase();
  if (!q) return "";
  if (/post.?doc/.test(q)) return "postdoctorate";
  if (/ph\.?d|doctor|d\.?sc|dba/.test(q)) return "doctorate";
  if (/master|m\.?(a|sc|com|tech|e|ca)\b|mba|pg |post.?grad|ll\.?m/.test(q)) return "postgraduate";
  if (/bachelor|b\.?(a|sc|com|tech|e|ca|ba)\b|graduate|mbbs|ll\.?b/.test(q)) return "graduate";
  if (/diploma|iti|vocational|certificate|polytechnic/.test(q)) return "vocational";
  if (/12|xii|hsc|intermediate|higher secondary/.test(q)) return "higher";
  if (/10|x\b|ssc|matric|secondary/.test(q)) return "secondary";
  return "";
};

const getHighestEducation = list =>
  [...(list || [])]
    .filter(item => (item.level || inferEducationLevel(item.qualification)) && item.status !== "Pursuing")
    .sort(
      (a, b) =>
        (getLevelMeta(b.level || inferEducationLevel(b.qualification))?.rank || 0) -
        (getLevelMeta(a.level || inferEducationLevel(a.qualification))?.rank || 0)
    )[0] || null;

const emptyForm = {
  email: "",
  password: "",
  role: "employee",

  employeeId: "",
  phone: "",
  department: "",
  designation: "",
  joiningDate: "",
  employmentStatus: "active",
  employmentType: "Full-time",
  workLocation: "",
  probationMonths: "",
  salary: "",
  manager: "",
  functionalManager: "",
  projectManagers: [],
  siteManager: "",
  personal: {
    firstName: "",
    middleName: "",
    lastName: "",
    dateOfBirth: "",
    gender: "",
    nationality: "",
    bloodGroup: "",
    maritalStatus: "",
    panNumber: "",
    aadhaarNumber: "",
    voterIdNumber: "",
    passportNumber: "",
  },

  contact: {
    personalEmail: "",
    alternatePhone: "",
    currentAddress: {
      addressLine: "",
      addressLine2: "",
      locality: "",
      city: "",
      district: "",
      state: "",
      country: "India",
      pincode: "",
    },
    permanentAddress: {
      addressLine: "",
      addressLine2: "",
      locality: "",
      city: "",
      district: "",
      state: "",
      country: "India",
      pincode: "",
    },
  },

  bank: {
    accountHolderName: "",
    bankName: "",
    branchName: "",
    branchAddress: "",
    accountNumber: "",
    ifscCode: "",
    accountType: "",
  },

  socialMedia: {
    facebook: "",
    linkedin: "",
    instagram: "",
    youtube: "",
  },

  emergencyContact: {
    name: "",
    relationship: "",
    phone: "",
    alternatePhone: "",
  },

  previousEmployment: {
    companyName: "",
    designation: "",
    experienceYears: "",
  },

  educationNotApplicable: false,
  education: [{ ...emptyEducation }],
};

const emptyFilters = {
  department: "",
  status: "",
};

const FORM_TABS = [
  { id: "account", label: "Account", icon: ShieldCheck },
  { id: "personal", label: "Personal", icon: UserRound },
  { id: "address", label: "Address", icon: MapPin },
  { id: "employment", label: "Employment", icon: BriefcaseBusiness },
  { id: "reporting", label: "Reporting", icon: Users },
  { id: "contact", label: "Contact", icon: Phone },
  { id: "bank", label: "Bank", icon: CreditCard },
  { id: "education", label: "Education", icon: GraduationCap },
  { id: "additional", label: "Additional", icon: FileText },
  { id: "documents", label: "Documents", icon: Upload },
];

const DOCUMENT_TYPES = [
  "Resume",
  "10th Certificate",
  "12th Certificate",
  "Diploma Certificate",
  "Degree Certificate",
  "PAN Card",
  "Aadhaar Card (Masked)",
  "Address Proof",
  "Passport",
  "Voter ID",
  "Offer Letter",
  "Joining Letter",
  "Employment Agreement",
  "Other",
];

const inputClass =
  "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 disabled:bg-slate-50";

const labelClass = "block text-sm font-medium text-slate-700";

const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50";

const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50";

const clone = value => JSON.parse(JSON.stringify(value));

const initials = name =>
  (name || "?")
    .split(" ")
    .filter(Boolean)
    .map(word => word[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

const getValue = (object, path) =>
  path.split(".").reduce((value, key) => value?.[key], object) ?? "";

const setValue = (object, path, value) => {
  const updated = clone(object);
  const keys = path.split(".");
  let current = updated;

  keys.forEach((key, index) => {
    if (index === keys.length - 1) {
      current[key] = value;
    } else {
      current[key] = current[key] || {};
      current = current[key];
    }
  });

  return updated;
};

// --------------------------------------------------
// OCR HELPERS
// --------------------------------------------------

const normalizeOCRDate = value => {
  if (!value) return "";
  const match = String(value).match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (!match) return "";
  const [, day, month, year] = match;
  const parsedDate = new Date(Number(year), Number(month) - 1, Number(day));
  if (
    parsedDate.getFullYear() !== Number(year) ||
    parsedDate.getMonth() !== Number(month) - 1 ||
    parsedDate.getDate() !== Number(day)
  ) return "";
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
};

const calculateAge = dateOfBirth => {
  if (!dateOfBirth) return "";
  const birthDate = new Date(`${dateOfBirth}T00:00:00`);
  if (Number.isNaN(birthDate.getTime())) return "";
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const beforeBirthday =
    today.getMonth() < birthDate.getMonth() ||
    (today.getMonth() === birthDate.getMonth() && today.getDate() < birthDate.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 ? String(age) : "";
};

const extractEmployeeDetails = text => {
  const cleanText = String(text || "")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ");
  const lines = cleanText.split("\n").map(line => line.trim()).filter(Boolean);
  const extracted = {};

  const panMatch = cleanText.match(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/i);
  if (panMatch) extracted["personal.panNumber"] = panMatch[0].toUpperCase();

  const aadhaarMatch = cleanText.match(/(?:\d[ -]?){12}/);
  if (aadhaarMatch) {
    const digits = aadhaarMatch[0].replace(/\D/g, "");
    if (digits.length === 12) extracted["personal.aadhaarNumber"] = `XXXX XXXX ${digits.slice(-4)}`;
  } else {
    const maskedAadhaar = cleanText.match(/(?:X{4}|\*{4}|\d{4})[ -]?(?:X{4}|\*{4}|\d{4})[ -]?(\d{4})/i);
    if (maskedAadhaar) extracted["personal.aadhaarNumber"] = `XXXX XXXX ${maskedAadhaar[1]}`;
  }

  const dobRegex = /(?:date of birth|dob|birth date|d\.?o\.?b\.?)\s*[:\-]?\s*(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4})/i;
  let dobMatch = cleanText.match(dobRegex);
  if (!dobMatch) {
    const index = lines.findIndex(line => /\b(date of birth|dob|birth date|d\.?o\.?b\.?)\b/i.test(line));
    if (index >= 0) {
      const candidate = lines[index].match(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}/)?.[0] ||
        lines[index + 1]?.match(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}/)?.[0];
      if (candidate) dobMatch = [candidate, candidate];
    }
  }
  const dob = normalizeOCRDate(dobMatch?.[1] || dobMatch?.[0]);
  if (dob) extracted["personal.dateOfBirth"] = dob;

  const nameLabelIndex = lines.findIndex(line =>
    /^(?:name|full name|name of (?:the )?(?:holder|individual))\s*[:\-]?\s*/i.test(line)
  );
  if (nameLabelIndex >= 0) {
    let name = lines[nameLabelIndex].replace(
      /^(?:name|full name|name of (?:the )?(?:holder|individual))\s*[:\-]?\s*/i, ""
    );
    if (!name && lines[nameLabelIndex + 1]) name = lines[nameLabelIndex + 1];
    name = name.replace(/[^a-zA-Z .'-]/g, "").replace(/\s+/g, " ").trim();
    const ignored = ["government of india", "income tax department", "permanent account number", "date of birth", "father name", "father's name", "signature"];
    if (name.length >= 3 && !ignored.includes(name.toLowerCase())) {
      const parts = name.split(" ").filter(Boolean);
      if (parts.length <= 4) {
        extracted["personal.firstName"] = parts[0];
        if (parts.length === 2) extracted["personal.lastName"] = parts[1];
        if (parts.length >= 3) {
          extracted["personal.middleName"] = parts.slice(1, -1).join(" ");
          extracted["personal.lastName"] = parts[parts.length - 1];
        }
      }
    }
  } else {
    const ignoredNameLines = /government of india|income tax department|permanent account number|father'?s? name|date of birth|signature|pan/i;
    const candidate = lines.find(line =>
      /^[A-Z][A-Z .'-]{2,}$/.test(line) &&
      !ignoredNameLines.test(line) &&
      line.trim().split(/\s+/).length >= 2 &&
      line.trim().split(/\s+/).length <= 4
    );
    if (candidate) {
      const parts = candidate.replace(/\s+/g, " ").trim().split(" ");
      extracted["personal.firstName"] = parts[0];
      if (parts.length === 2) extracted["personal.lastName"] = parts[1];
      if (parts.length >= 3) {
        extracted["personal.middleName"] = parts.slice(1, -1).join(" ");
        extracted["personal.lastName"] = parts[parts.length - 1];
      }
    }
  }

  const genderMatch = cleanText.match(/\b(MALE|FEMALE)\b/i);
  if (genderMatch) extracted["personal.gender"] = genderMatch[1].toLowerCase() === "male" ? "Male" : "Female";

  return extracted;
};

const extractAddressDetails = text => {
  const cleanText = String(text || "").replace(/\r/g, "\n");
  const lines = cleanText.split("\n").map(line => line.trim()).filter(Boolean);
  const extracted = {};
  const joined = lines.join(" ");
  const pin = joined.match(/\b\d{6}\b/);
  if (pin) extracted["contact.currentAddress.pincode"] = pin[0];

  const labeled = (label, pattern) => {
    const match = cleanText.match(pattern);
    if (match?.[1]) extracted[`contact.currentAddress.${label}`] = match[1].trim().replace(/[,.]+$/, "");
  };
  labeled("locality", /\b(?:locality|area|sector|colony|mohalla)\s*[:\-]?\s*([A-Za-z0-9 ,.-]{2,60})/i);
  labeled("district", /\b(?:district|dist\.?|dt\.?|zila)\s*[:\-]?\s*([A-Za-z ]{2,40})/i);
  labeled("city", /\b(?:city|town|village)\s*[:\-]?\s*([A-Za-z ]{2,40})/i);
  labeled("state", /\b(?:state)\s*[:\-]?\s*([A-Za-z ]{2,40})/i);

  const addressStart = lines.findIndex(line => /\b(address|residing at|s\/o|d\/o|w\/o|c\/o)\b/i.test(line));
  if (addressStart >= 0) {
    const addressLines = lines.slice(addressStart, Math.min(lines.length, addressStart + 4));
    const address = addressLines.join(", ").replace(/\b\d{6}\b/, "").trim().replace(/[ ,]+$/, "");
    if (address) extracted["contact.currentAddress.addressLine"] = address;
  }
  if (pin && !extracted["contact.currentAddress.addressLine"]) {
    const beforePin = joined.split(pin[0])[0].trim();
    if (beforePin.length > 8) extracted["contact.currentAddress.addressLine"] = beforePin.slice(-180);
  }
  if (/\bindia\b/i.test(cleanText)) extracted["contact.currentAddress.country"] = "India";
  return extracted;
};

const extractBankDetails = text => {
  const cleanText = String(text || "")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ");

  const extracted = {};

  // Account number: extract only when explicitly labelled.
  const accountMatch = cleanText.match(
    /(?:account\s*(?:no\.?|number)|a\/c\s*(?:no\.?|number)?|account\s*#)\s*[:.-]?\s*(\d{9,18})/i
  );
  if (accountMatch) extracted["bank.accountNumber"] = accountMatch[1];

  // IFSC code
  const ifscMatch = cleanText.match(/\b[A-Z]{4}0[A-Z0-9]{6}\b/i);
  if (ifscMatch) extracted["bank.ifscCode"] = ifscMatch[0].toUpperCase();

  const extractLabel = pattern => {
    const match = cleanText.match(pattern);
    return match?.[1]?.trim().replace(/[,:;]+$/, "") || "";
  };

  const holderName = extractLabel(
    /(?:account\s*holder(?:'s)?\s*name|name\s*of\s*account\s*holder|customer\s*name)\s*[:.-]?\s*([A-Z][A-Z .'-]{2,60})/i
  );
  if (holderName) extracted["bank.accountHolderName"] = holderName;

  const bankName = extractLabel(
    /\b(SBI|State Bank of India|HDFC Bank|ICICI Bank|Axis Bank|Punjab National Bank|Canara Bank|Bank of Baroda|Union Bank of India|Indian Bank|Kotak Mahindra Bank|IDBI Bank|IndusInd Bank|Yes Bank)\b/i
  );
  if (bankName) extracted["bank.bankName"] = bankName;

  const branchName = extractLabel(
    /(?:branch\s*name|branch)\s*[:.-]\s*([A-Z0-9][A-Z0-9 ,.'()/-]{2,70})/i
  );
  if (branchName) extracted["bank.branchName"] = branchName;

  const branchAddress = extractLabel(
    /(?:branch\s*address|address\s*of\s*branch)\s*[:.-]\s*([A-Z0-9][A-Z0-9 ,.'()/-]{5,120})/i
  );
  if (branchAddress) extracted["bank.branchAddress"] = branchAddress;

  return extracted;
};

// --------------------------------------------------
// EMPLOYEE HELPERS
// --------------------------------------------------

const getEmployeeName = employee => {
  const personal = employee.personal || {};

  return (
    [personal.firstName, personal.middleName, personal.lastName]
      .filter(Boolean)
      .join(" ") ||
    employee.user?.name ||
    "Unknown employee"
  );
};

const formatTenure = joiningDate => {
  if (!joiningDate) return "-";
  const start = new Date(joiningDate);
  if (Number.isNaN(start.getTime())) return "-";
  const now = new Date();
  let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  if (now.getDate() < start.getDate()) months -= 1;
  if (months < 0) return "Not joined yet";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return (
    [years && `${years} yr`, rest && `${rest} mo`].filter(Boolean).join(" ") ||
    "Less than a month"
  );
};

const getProbationEnd = employee => {
  if (!employee.joiningDate || !employee.probationMonths) return "";
  const end = new Date(employee.joiningDate);
  if (Number.isNaN(end.getTime())) return "";
  end.setMonth(end.getMonth() + Number(employee.probationMonths));
  return end.toISOString().slice(0, 10);
};

const getProfileCompleteness = employee => {
  const checks = [
    ["Name", employee.personal?.firstName && employee.personal?.lastName],
    ["Date of birth", employee.personal?.dateOfBirth],
    ["Gender", employee.personal?.gender],
    ["Phone", employee.phone],
    ["Department", employee.department],
    ["Designation", employee.designation],
    ["Reporting manager", employee.manager],
    ["Current address", employee.contact?.currentAddress?.addressLine],
    ["Bank account", employee.bank?.accountNumber],
    ["Emergency contact", employee.emergencyContact?.phone],
    ["Education", employee.educationNotApplicable || (employee.education || []).length > 0],
  ];
  const missing = checks.filter(([, ok]) => !ok).map(([label]) => label);
  return {
    percent: Math.round(((checks.length - missing.length) / checks.length) * 100),
    missing,
  };
};

const normalizeEmployee = employee => {
  const personal = employee.personal || {};

  const education =
    Array.isArray(employee.education) && employee.education.length
      ? employee.education.map(item => ({
        level: item.level || inferEducationLevel(item.qualification),
        qualification: item.qualification || "",
        institution: item.institution || "",
        boardOrUniversity: item.boardOrUniversity || "",
        specialization: item.specialization || "",
        startYear: item.startYear || "",
        passingYear: item.passingYear || "",
        status: item.status || "Completed",
        gradeType: item.gradeType || "Percentage",
        marks: item.marks || "",
      }))
      : [{ ...emptyEducation }];

  return {
    ...clone(emptyForm),

    email: employee.user?.email || "",
    role: employee.user?.role || "employee",

    employeeId: employee.employeeId || "",
    phone: employee.phone || "",
    department: employee.department || "",
    designation: employee.designation || "",
    joiningDate: employee.joiningDate?.slice(0, 10) || "",
    employmentStatus: employee.employmentStatus || "active",
    employmentType: employee.employmentType || "Full-time",
    workLocation: employee.workLocation || "",
    probationMonths: employee.probationMonths ?? "",
    functionalManager:
      employee.functionalManager?._id ||
      employee.functionalManager ||
      "",

    projectManagers: Array.isArray(employee.projectManagers)
      ? employee.projectManagers.map(item =>
        typeof item === "object" ? item?._id : item
      ).filter(Boolean)
      : [],

    siteManager:
      employee.siteManager?._id ||
      employee.siteManager ||
      "",
    salary: employee.salary ?? "",
    manager: employee.manager?._id || employee.manager || "",

    personal: {
      ...clone(emptyForm.personal),
      ...personal,
      dateOfBirth: personal.dateOfBirth?.slice(0, 10) || "",
      // The API returns only the last 4 digits; the field shows them masked.
      aadhaarNumber: maskAadhaar(personal.aadhaarLast4),
    },

    contact: {
      ...clone(emptyForm.contact),
      ...employee.contact,
      currentAddress: {
        ...clone(emptyForm.contact.currentAddress),
        ...employee.contact?.currentAddress,
      },
      permanentAddress: {
        ...clone(emptyForm.contact.permanentAddress),
        ...employee.contact?.permanentAddress,
      },
    },

    bank: {
      ...clone(emptyForm.bank),
      ...employee.bank,
    },

    socialMedia: {
      ...clone(emptyForm.socialMedia),
      ...employee.socialMedia,
    },

    emergencyContact: {
      ...clone(emptyForm.emergencyContact),
      ...employee.emergencyContact,
    },

    previousEmployment: {
      ...clone(emptyForm.previousEmployment),
      ...employee.previousEmployment,
    },

    educationNotApplicable: Boolean(employee.educationNotApplicable),
    education,
  };
};

// --------------------------------------------------
// FORM DATA
// --------------------------------------------------

const buildFormData = (form, files, editing) => {
  const formData = new FormData();

  const fields = [
    "employeeId",
    "phone",
    "department",
    "designation",
    "joiningDate",
    "employmentStatus",
    "manager",
    "functionalManager",
    "siteManager",
    "employmentType",
    "workLocation",
    "probationMonths",
    "salary",
  ];

  if (!editing) {
    fields.push("email", "password", "role");
  }

  // Locked on edit: change through a transfer, promotion or correction.
  const locked = ["department", "designation", "manager", "functionalManager", "siteManager", "employmentStatus"];

  fields.filter(key => !(editing && locked.includes(key))).forEach(key => {
    const value = form[key];

    if (value !== "" && value !== null && value !== undefined) {
      formData.append(key, value);
    } else if (
      editing &&
      ["manager", "functionalManager", "siteManager"].includes(key)
    ) {
      formData.append(key, "");
    }
  });
  if (!editing) {
    formData.append(
      "projectManagers",
      JSON.stringify(form.projectManagers || [])
    );
  }

  // Aadhaar: only the last 4 digits leave the browser (submit has checked
  // the input with readAadhaarInput).
  const personal = { ...form.personal, aadhaarLast4: readAadhaarInput(form.personal.aadhaarNumber).last4 };
  delete personal.aadhaarNumber;
  formData.append("personal", JSON.stringify(personal));

  ["contact", "bank", "socialMedia", "emergencyContact", "previousEmployment"].forEach(key => {
    formData.append(key, JSON.stringify(form[key]));
  });

  const education = form.educationNotApplicable
    ? []
    : form.education.filter(hasEducationContent);

  formData.append("educationNotApplicable", String(Boolean(form.educationNotApplicable)));
  formData.append("education", JSON.stringify(education));

  if (files.profilePicture) {
    formData.append("profilePicture", files.profilePicture);
  }

  files.documents.forEach(file => {
    formData.append("documents", file);
  });

  if (files.documents.length) {
    formData.append(
      "documentTypes",
      JSON.stringify(
        files.documents.map(
          (file, index) => files.documentTypes?.[index] || files.documentType || "Other"
        )
      )
    );
  }

  return formData;
};

// --------------------------------------------------
// REUSABLE UI
// --------------------------------------------------

function SectionHeading({ title, description }) {
  return (
    <div className="mb-5 border-b border-slate-100 pb-4">
      <h3 className="text-base font-bold text-slate-800">{title}</h3>
      {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
    </div>
  );
}

function StatCard({ title, value, description, icon: Icon, color }) {
  const colors = {
    indigo: "bg-indigo-50 text-indigo-600",
    emerald: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    rose: "bg-rose-50 text-rose-600",
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">{title}</p>
          <h3 className="mt-3 text-3xl font-bold tracking-tight text-slate-900">{value}</h3>
          <p className="mt-1 text-xs text-slate-400">{description}</p>
        </div>

        <div className={`rounded-xl p-3 ${colors[color]}`}>
          <Icon size={22} />
        </div>
      </div>
    </div>
  );
}

function Avatar({ name, size = "md" }) {
  const sizes = {
    sm: "h-9 w-9 text-xs",
    md: "h-11 w-11 text-sm",
    lg: "h-16 w-16 text-xl",
  };

  return (
    <div
      className={`${sizes[size]} grid shrink-0 place-items-center rounded-2xl bg-indigo-100 font-bold text-indigo-700`}
    >
      {initials(name)}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  required = false,
  disabled = false,
  ...props
}) {
  return (
    <label className={labelClass}>
      {label}
      {required && <span className="ml-1 text-red-500">*</span>}

      <input
        className={inputClass}
        type={type}
        value={value ?? ""}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder || `Enter ${label.toLowerCase()}`}
        required={required}
        disabled={disabled}
        {...props}
      />
    </label>
  );
}

// Organization fields and reporting lines aren't edited here, so every
// change is in the employee's history (server: utils/employeeOrgLock.js).
function LockedOrgNote() {
  return (
    <p className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      Company, location, department, designation and the managers change through a{" "}
      <Link to="/organization/transfers" className="font-semibold underline">
        transfer or promotion
      </Link>
      . If the record is simply wrong, use <strong>Correct a mistake</strong> on the same page.
    </p>
  );
}

function SelectField({ label, value, onChange, options, required = false, disabled = false }) {
  return (
    <label className={labelClass}>
      {label}
      {required && !disabled && <span className="ml-1 text-red-500">*</span>}

      <select
        className={inputClass}
        value={value ?? ""}
        onChange={event => onChange(event.target.value)}
        required={required && !disabled}
        disabled={disabled}
      >
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// --------------------------------------------------
// MAIN COMPONENT
// --------------------------------------------------

export default function Employees() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // Employee whose set-password link is being replaced.
  const [inviteFor, setInviteFor] = useState(null);

  const isAdmin = user?.role === "hr";
  const isManager = user?.role === "manager";

  const [data, setData] = useState({ items: [], pages: 1, total: 0 });
  const [managers, setManagers] = useState([]);

  const [query, setQuery] = useState({
    search: "",
    department: "",
    status: "",
    page: 1,
  });

  const [searchInput, setSearchInput] = useState("");
  const [filterInput, setFilterInput] = useState(emptyFilters);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [modal, setModal] = useState(false);
  const [previewModal, setPreviewModal] = useState(false);
  const [previewEmployee, setPreviewEmployee] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(clone(emptyForm));
  const [activeTab, setActiveTab] = useState("account");

  const [files, setFiles] = useState({
    profilePicture: null,
    documents: [],
    documentTypes: [],
    documentType: "Other",
  });

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [viewMode, setViewMode] = useState("table");

  // OCR states: separate identity and address uploads.
  const [ocrFiles, setOcrFiles] = useState({ identity: null, address: null });
  const [identityDocumentType, setIdentityDocumentType] = useState("Aadhaar Card (Masked)");
  const [addressDocumentType, setAddressDocumentType] = useState("Address Proof");
  const [ocrTarget, setOcrTarget] = useState("identity");
  const [ocrMessageTarget, setOcrMessageTarget] = useState("identity");
  const [ocrErrorTarget, setOcrErrorTarget] = useState("identity");
  const [verifiedFields, setVerifiedFields] = useState({});

  // Remounts the address forms after the address is replaced wholesale
  // (copy current to permanent), so the PIN lookup treats it as opened.
  const [addressKey, setAddressKey] = useState(0);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrError, setOcrError] = useState("");
  const [ocrMessage, setOcrMessage] = useState("");
  const [ocrText, setOcrText] = useState("");

  // Bank document OCR states
  const [bankOcrFile, setBankOcrFile] = useState(null);
  const [bankOcrDocumentType, setBankOcrDocumentType] = useState("Cancelled Cheque");
  const [bankOcrLoading, setBankOcrLoading] = useState(false);
  const [bankOcrProgress, setBankOcrProgress] = useState(0);
  const [bankOcrError, setBankOcrError] = useState("");
  const [bankOcrMessage, setBankOcrMessage] = useState("");
  const [bankOcrText, setBankOcrText] = useState("");
  const [confirmAccountNumber, setConfirmAccountNumber] = useState("");

  // ------------------------------------------------
  // FETCH EMPLOYEES
  // ------------------------------------------------

  useEffect(() => {
    let ignore = false;

    const fetchEmployees = async () => {
      setLoading(true);

      try {
        const params = Object.fromEntries(
          Object.entries(query).filter(([, value]) => value !== "")
        );

        const response = await api.get("/employees", { params });

        if (!ignore) {
          setData({
            items: response.data.items || [],
            pages: response.data.pages || 1,
            total: response.data.total || 0,
          });

          setError("");
        }
      } catch (err) {
        if (!ignore) setError(errMsg(err));
      } finally {
        if (!ignore) setLoading(false);
      }
    };

    fetchEmployees();

    return () => {
      ignore = true;
    };
  }, [query, reloadKey]);

  // ------------------------------------------------
  // FETCH MANAGERS
  // ------------------------------------------------

  useEffect(() => {
    if (!isAdmin) return;

    let ignore = false;

    const fetchManagers = async () => {
      try {
        const firstResponse = await api.get("/employees", {
          params: { page: 1, limit: 100 },
        });

        const allEmployees = [...(firstResponse.data.items || [])];
        const totalPages = Math.max(1, Number(firstResponse.data.pages) || 1);

        for (let page = 2; page <= totalPages; page += 1) {
          const response = await api.get("/employees", {
            params: { page, limit: 100 },
          });

          allEmployees.push(...(response.data.items || []));
        }

        if (!ignore) {
          setManagers(
            allEmployees.filter(
              employee =>
                employee.user?.role === "manager" &&
                employee.employmentStatus !== "inactive" &&
                employee.employmentStatus !== "terminated" &&
                employee.user?.isActive !== false
            )
          );
        }
      } catch {
        if (!ignore) setManagers([]);
      }
    };

    fetchManagers();

    return () => {
      ignore = true;
    };
  }, [isAdmin, reloadKey]);

  // ------------------------------------------------
  // DASHBOARD STATISTICS
  // ------------------------------------------------

  const statistics = useMemo(() => {
    const employees = data.items;

    return {
      active: employees.filter(employee => employee.employmentStatus === "active").length,
      probation: employees.filter(employee => employee.employmentStatus === "probation").length,
      inactive: employees.filter(
        employee =>
          employee.employmentStatus === "inactive" ||
          employee.employmentStatus === "terminated"
      ).length,
    };
  }, [data.items]);

  // ------------------------------------------------
  // FORM HELPERS
  // ------------------------------------------------

  const resetOCR = () => {
    // Identity and address OCR
    setOcrFiles({ identity: null, address: null });
    setOcrLoading(false);
    setOcrProgress(0);
    setOcrError("");
    setOcrMessage("");
    setOcrText("");
    setOcrTarget("identity");
    setOcrMessageTarget("identity");
    setOcrErrorTarget("identity");

    setIdentityDocumentType("Aadhaar Card (Masked)");
    setAddressDocumentType("Address Proof");
    setVerifiedFields({});

    // Bank document OCR
    setBankOcrFile(null);
    setBankOcrDocumentType("Cancelled Cheque");
    setBankOcrLoading(false);
    setBankOcrProgress(0);
    setBankOcrError("");
    setBankOcrMessage("");
    setBankOcrText("");

    // Account number confirmation
    setConfirmAccountNumber("");
  };

  const resetFiles = () => {
    setFiles({
      profilePicture: null,
      documents: [],
      documentTypes: [],
      documentType: "Other",
    });
  };

  // Creating an employee: /employees/new (CreateEmployeePage). This modal edits.

  const openEdit = async employee => {
    setFormError("");
    setError("");

    try {
      const response = await api.get(`/employees/${employee._id}`);

      const fullEmployee =
        response.data.employee ||
        response.data.data?.employee ||
        response.data;

      setEditingId(employee._id);

      const normalizedForm = normalizeEmployee(fullEmployee);
      setForm(normalizedForm);
      setAddressKey(key => key + 1);

      setActiveTab("personal");
      resetFiles();
      resetOCR();

      setConfirmAccountNumber(normalizedForm.bank.accountNumber || "");

      setModal(true);
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const openPreview = async employee => {
    setPreviewLoading(true);
    setPreviewModal(true);
    setPreviewEmployee(null);

    try {
      const response = await api.get(`/employees/${employee._id}`);

      setPreviewEmployee(
        response.data.employee ||
        response.data.data?.employee ||
        response.data
      );
    } catch (err) {
      setError(errMsg(err));
      setPreviewModal(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const updateField = (path, value) => {
    setForm(previous => setValue(previous, path, value));
    setVerifiedFields(previous => ({ ...previous, [path]: false }));
  };

  // ------------------------------------------------
  // OCR SCANNING
  // ------------------------------------------------

  const scanEmployeeDocument = async target => {
    const selectedFile = ocrFiles[target];

    if (!selectedFile) {
      setOcrError("Please select an image before scanning.");
      setOcrErrorTarget(target);
      return;
    }

    if (!selectedFile.type.startsWith("image/")) {
      setOcrError("Please select a JPG, PNG or WEBP image.");
      setOcrErrorTarget(target);
      return;
    }

    if (selectedFile.size > 5 * 1024 * 1024) {
      setOcrError("Image size must not exceed 5 MB.");
      setOcrErrorTarget(target);
      return;
    }

    try {
      setOcrTarget(target);
      setOcrLoading(true);
      setOcrProgress(0);
      setOcrError("");
      setOcrMessage("");
      setOcrText("");

      const recognizedText = await recognizeImage(selectedFile, { onProgress: setOcrProgress });
      setOcrText(recognizedText);

      const documentType = target === "identity" ? identityDocumentType : addressDocumentType;

      setFiles(previous => {
        const exists = previous.documents.some(
          file =>
            file.name === selectedFile.name &&
            file.size === selectedFile.size &&
            file.lastModified === selectedFile.lastModified
        );

        if (exists) return previous;

        return {
          ...previous,
          documents: [...previous.documents, selectedFile],
          documentTypes: [...(previous.documentTypes || []), documentType],
        };
      });

      const extracted =
        target === "identity"
          ? extractEmployeeDetails(recognizedText)
          : extractAddressDetails(recognizedText);

      const entries = Object.entries(extracted);

      const fieldsToFill = entries.filter(
        ([path, value]) => Boolean(value) && !getValue(form, path)
      );

      setForm(previous => {
        let updated = previous;

        fieldsToFill.forEach(([path, value]) => {
          // OCR must never overwrite an existing value.
          if (!getValue(updated, path)) updated = setValue(updated, path, value);
        });

        return updated;
      });

      if (fieldsToFill.length) {
        setVerifiedFields(previous => {
          const next = { ...previous };
          fieldsToFill.forEach(([path]) => {
            next[path] = false;
          });
          return next;
        });
      }

      setOcrMessage(
        entries.length === 0
          ? "Text was detected, but no supported fields could be identified. Enter the details manually. The scanned image has been added with its document type."
          : `${entries.length} field(s) detected; ${fieldsToFill.length} empty field(s) filled. Review each value and tick its Verified checkbox after checking it against the document.`
      );

      setOcrMessageTarget(target);
      setActiveTab(target === "identity" ? "personal" : "address");
    } catch (scanError) {
      console.error("OCR scanning error:", scanError);
      setOcrError("Unable to scan this image. Try a clearer JPG or PNG image.");
      setOcrErrorTarget(target);
    } finally {
      setOcrLoading(false);
    }
  };

  const scanBankDocument = async () => {
    const selectedFile = bankOcrFile;

    if (!selectedFile) {
      setBankOcrError("Please upload a cancelled cheque or bank passbook.");
      return;
    }

    // Tesseract directly supports images, not PDF files.
    if (!selectedFile.type.startsWith("image/")) {
      setBankOcrError("Please select a JPG, PNG or WEBP image.");
      return;
    }

    if (selectedFile.size > 5 * 1024 * 1024) {
      setBankOcrError("File size must not exceed 5 MB.");
      return;
    }

    try {
      setBankOcrLoading(true);
      setBankOcrProgress(0);
      setBankOcrError("");
      setBankOcrMessage("");
      setBankOcrText("");

      const recognizedText = await recognizeImage(selectedFile, { onProgress: setBankOcrProgress });

      setBankOcrText(recognizedText);

      const extracted = extractBankDetails(recognizedText);
      const entries = Object.entries(extracted);

      const fieldsToFill = entries.filter(
        ([path, value]) => Boolean(value) && !getValue(form, path)
      );

      setForm(previous => {
        let updated = previous;

        fieldsToFill.forEach(([path, value]) => {
          // Never overwrite manually entered banking details.
          if (!getValue(updated, path)) {
            updated = setValue(updated, path, value);
          }
        });

        return updated;
      });

      // Add uploaded document to employee documents.
      setFiles(previous => {
        const exists = previous.documents.some(
          file =>
            file.name === selectedFile.name &&
            file.size === selectedFile.size &&
            file.lastModified === selectedFile.lastModified
        );

        if (exists) return previous;

        return {
          ...previous,
          documents: [...previous.documents, selectedFile],
          documentTypes: [...(previous.documentTypes || []), bankOcrDocumentType],
        };
      });

      setBankOcrMessage(
        fieldsToFill.length
          ? `${fieldsToFill.length} bank field(s) detected and filled. Please verify every value against your bank document.`
          : "No empty bank fields could be populated. Please check the OCR text and enter the details manually."
      );

      setActiveTab("bank");
    } catch (scanError) {
      console.error("Bank OCR error:", scanError);
      setBankOcrError("Unable to scan this document. Please try a clearer image.");
    } finally {
      setBankOcrLoading(false);
    }
  };

  // ------------------------------------------------
  // EDUCATION HELPERS
  // ------------------------------------------------

  const updateEducation = (index, key, value) => {
    setForm(previous => {
      const education = [...previous.education];

      education[index] = {
        ...education[index],
        [key]: value,
      };

      return { ...previous, education };
    });
  };

  const addEducation = (level = "") => {
    setForm(previous => {
      const entry = { ...emptyEducation, level };
      const onlyBlank =
        previous.education.length === 1 &&
        !hasEducationContent(previous.education[0]);

      return {
        ...previous,
        educationNotApplicable: false,
        education: onlyBlank ? [entry] : [...previous.education, entry],
      };
    });
  };

  const removeEducation = index => {
    setForm(previous => ({
      ...previous,
      education:
        previous.education.length > 1
          ? previous.education.filter((_, i) => i !== index)
          : [{ ...emptyEducation }],
    }));
  };

  const toggleEducationNotApplicable = checked => {
    setForm(previous => ({
      ...previous,
      educationNotApplicable: checked,
      education: checked ? [{ ...emptyEducation }] : previous.education,
    }));
  };

  // ------------------------------------------------
  // CSV EXPORT
  // ------------------------------------------------

  const exportEmployeesCsv = () => {
    const rows = [
      ["Employee ID", "Name", "Email", "Phone", "Department", "Designation", "Status", "Joining Date"],
      ...data.items.map(employee => [
        employee.employeeId,
        employee.user?.name || getEmployeeName(employee),
        employee.user?.email,
        employee.phone,
        employee.department,
        employee.designation,
        employee.employmentStatus,
        employee.joiningDate?.slice(0, 10),
      ]),
    ];

    const csv = rows
      .map(row => row.map(cell => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `employees-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const closeModal = () => {
    if (saving || ocrLoading || bankOcrLoading) return;

    setModal(false);
    setEditingId(null);
    setFormError("");
    resetFiles();
    resetOCR();
  };

  const goToTab = direction => {
    const currentIndex = FORM_TABS.findIndex(tab => tab.id === activeTab);
    const nextIndex = currentIndex + direction;

    if (nextIndex >= 0 && nextIndex < FORM_TABS.length) {
      setActiveTab(FORM_TABS[nextIndex].id);
    }
  };

  // ------------------------------------------------
  // SUBMIT FORM
  // ------------------------------------------------

  const submit = async event => {
    event.preventDefault();
    setFormError("");

    if (ocrLoading) {
      setFormError("Please wait for document scanning to finish.");
      setActiveTab(ocrTarget === "address" ? "address" : "personal");
      return;
    }

    // Prevent saving while bank document OCR is running.
    if (bankOcrLoading) {
      setFormError("Please wait for bank document scanning to finish.");
      setActiveTab("bank");
      return;
    }

    // Validate bank account number confirmation
    const accountNumber = String(form.bank?.accountNumber || "").trim();
    const confirmedAccountNumber = String(confirmAccountNumber || "").trim();

    if (
      accountNumber &&
      ((!editingId && !confirmedAccountNumber) ||
        (confirmedAccountNumber && accountNumber !== confirmedAccountNumber))
    ) {
      setActiveTab("bank");
      setFormError(
        !confirmedAccountNumber
          ? "Please confirm the bank account number."
          : "Bank account numbers do not match."
      );
      return;
    }

    if (!form.personal.firstName.trim()) {
      setActiveTab("personal");
      setFormError("First name is required.");
      return;
    }

    if (!form.personal.lastName.trim()) {
      setActiveTab("personal");
      setFormError("Last name is required.");
      return;
    }

    const aadhaar = readAadhaarInput(form.personal.aadhaarNumber);
    if (aadhaar.error) {
      setActiveTab("personal");
      setFormError(aadhaar.error);
      return;
    }

    if (!form.employeeId.trim()) {
      setActiveTab("employment");
      setFormError("Employee ID is required.");
      return;
    }

    if (!editingId && !form.department.trim()) {
      setActiveTab("employment");
      setFormError("Department is required.");
      return;
    }

    if (!form.joiningDate) {
      setActiveTab("employment");
      setFormError("Joining date is required.");
      return;
    }

    // On edit the manager is locked (set through a transfer or correction).
    if (!editingId && form.role === "employee" && !form.manager) {
      setActiveTab("employment");
      setFormError("Please select a reporting manager for this employee.");
      return;
    }

    if (!editingId) {
      if (!form.email.trim()) {
        setActiveTab("account");
        setFormError("Work email is required.");
        return;
      }

      if (form.password.length < 8) {
        setActiveTab("account");
        setFormError("Password must contain at least 8 characters.");
        return;
      }
    }

    // Education validation
    if (!form.educationNotApplicable) {
      const currentYear = new Date().getFullYear();
      const entries = form.education.filter(hasEducationContent);

      for (let i = 0; i < entries.length; i += 1) {
        const item = entries[i];
        const label = `Qualification ${i + 1}`;
        const fail = message => {
          setActiveTab("education");
          setFormError(`${label}: ${message}`);
        };

        if (!item.level) return fail("select an education type.");
        if (!String(item.qualification).trim()) return fail("enter the qualification / degree name.");
        if (!String(item.institution).trim()) return fail("enter the institution name.");

        const passing = Number(item.passingYear);
        const start = Number(item.startYear);

        if (item.status === "Completed") {
          if (!passing || passing < 1950 || passing > currentYear) {
            return fail(`passing year must be between 1950 and ${currentYear}.`);
          }
        } else if (item.passingYear && (passing < currentYear - 1 || passing > currentYear + 10)) {
          return fail("expected completion year looks incorrect.");
        }

        if (start && passing && start > passing) {
          return fail("start year cannot be after the passing year.");
        }
      }
    }

    setSaving(true);

    try {
      const formData = buildFormData(form, files, Boolean(editingId));

      if (editingId) {
        await api.put(`/employees/${editingId}`, formData);
      } else {
        await api.post("/employees", formData);
      }

      setModal(false);
      setEditingId(null);
      resetFiles();
      resetOCR();
      setReloadKey(key => key + 1);
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  // ------------------------------------------------
  // DEACTIVATE EMPLOYEE
  // ------------------------------------------------

  const deactivate = async employee => {
    const name = employee.user?.name || getEmployeeName(employee);

    const confirmed = window.confirm(
      `Deactivate ${name}? They will no longer be able to log in.`
    );

    if (!confirmed) return;

    try {
      setError("");
      await api.patch(`/employees/${employee._id}/deactivate`);
      setReloadKey(key => key + 1);
    } catch (err) {
      setError(errMsg(err));
    }
  };

  // ------------------------------------------------
  // REACTIVATE EMPLOYEE
  // ------------------------------------------------

  // A rejoin is a lifecycle action (new stint, dates, reason): open the
  // employee's panel, where "Rejoin" is offered under Employment lifecycle.
  const reactivate = async employee => {
    try {
      setError("");
      await openPreview(employee);
    } catch (err) {
      setError(errMsg(err));
    }
  };

  // ------------------------------------------------
  // EMPLOYEE ACTIONS
  // ------------------------------------------------

  const EmployeeActions = ({ employee, compact = false }) => {
    const isInactive = employee.employmentStatus === "inactive";
    const isTerminated = employee.employmentStatus === "terminated";

    const canDeactivate =
      !isInactive && !isTerminated && employee.user?.isActive !== false;

    const buttonClass =
      "rounded-lg p-2 transition disabled:cursor-not-allowed disabled:opacity-50";

    return (
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => openPreview(employee)}
          className={`${buttonClass} text-slate-500 hover:bg-indigo-100 hover:text-indigo-700`}
          aria-label="View employee"
          title="View profile"
        >
          <Eye size={compact ? 16 : 17} />
        </button>

        {isAdmin && (
          <>
            {employee.user?.mustSetPassword && (
              <button
                type="button"
                onClick={() => setInviteFor(employee)}
                className={`${buttonClass} text-amber-600 hover:bg-amber-50 hover:text-amber-700`}
                aria-label="Set-password link (not set yet)"
                title="Hasn't set a password yet: make a new link"
              >
                <Link2 size={compact ? 16 : 17} />
              </button>
            )}

            <button
              type="button"
              onClick={() => openEdit(employee)}
              className={`${buttonClass} text-slate-500 hover:bg-indigo-100 hover:text-indigo-700`}
              aria-label="Edit employee"
              title="Edit employee"
            >
              <Pencil size={compact ? 16 : 17} />
            </button>

            {(isInactive || isTerminated) && (
              <button
                type="button"
                onClick={() => reactivate(employee)}
                className={`${buttonClass} text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700`}
                aria-label="Rejoin employee"
                title="Rejoin (opens the employment lifecycle)"
              >
                <UserCheck size={compact ? 16 : 17} />
              </button>
            )}

            {canDeactivate && (
              <button
                type="button"
                onClick={() => deactivate(employee)}
                className={`${buttonClass} text-slate-500 hover:bg-red-50 hover:text-red-600`}
                aria-label="Deactivate employee"
                title="Deactivate employee"
              >
                <UserX size={compact ? 16 : 17} />
              </button>
            )}
          </>
        )}
      </div>
    );
  };

  // ------------------------------------------------
  // FILTERS AND PAGINATION
  // ------------------------------------------------

  const applySearch = event => {
    event.preventDefault();

    setQuery({
      search: searchInput.trim(),
      ...filterInput,
      page: 1,
    });
  };

  const clearFilters = () => {
    setSearchInput("");
    setFilterInput(emptyFilters);

    setQuery({
      search: "",
      department: "",
      status: "",
      page: 1,
    });
  };

  // ------------------------------------------------
  // FORM FIELD RENDERERS
  // ------------------------------------------------

  const field = (label, path, props = {}) => (
    <Field
      label={label}
      value={getValue(form, path)}
      onChange={value => updateField(path, value)}
      {...props}
    />
  );

  const selectField = (label, path, options) => (
    <SelectField
      label={label}
      value={getValue(form, path)}
      onChange={value => updateField(path, value)}
      options={options}
    />
  );

  // Current / permanent address with the shared PIN-lookup form.
  const addressFields = which => {
    const address = form.contact?.[which] || {};
    return (
      <AddressFields
        key={`${which}-${addressKey}`}
        idPrefix={`employee-${which}`}
        optional
        lineMaxLength={300}
        value={toAddressValue(address, EMPLOYEE_ADDRESS_KEYS)}
        onChange={(name, value) =>
          updateField(`contact.${which}.${storedKey(name, EMPLOYEE_ADDRESS_KEYS)}`, value)
        }
      />
    );
  };

  const verifiedField = (label, path, props = {}) => (
    <div className="min-w-0">
      <Field
        label={label}
        value={getValue(form, path)}
        onChange={value => updateField(path, value)}
        {...props}
      />
      <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
        <input
          type="checkbox"
          checked={Boolean(verifiedFields[path])}
          onChange={event =>
            setVerifiedFields(previous => ({ ...previous, [path]: event.target.checked }))
          }
          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
        />
        Verified manually
      </label>
    </div>
  );

  const renderOCRPanel = (target, title, description, documentType, setDocumentType, documentOptions) => {
    const selectedFile = ocrFiles[target];
    const isThisLoading = ocrLoading && ocrTarget === target;

    return (
      <div className="mb-6 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-indigo-100 p-3 text-indigo-600">
            <ScanText size={23} />
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="font-bold text-slate-800">{title}</h4>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{description}</p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(180px,220px)_1fr]">
          <SelectField
            label="Document type"
            value={documentType}
            onChange={setDocumentType}
            options={documentOptions.map(value => ({ value, label: value }))}
          />

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-indigo-200 bg-white p-4 text-center transition hover:border-indigo-400 hover:bg-indigo-50/40">
            <ImagePlus size={25} className="text-indigo-500" />
            <span className="mt-2 text-sm font-semibold text-slate-700">
              {selectedFile?.name || "Choose document image"}
            </span>
            <span className="mt-1 text-xs text-slate-400">JPG, PNG or WEBP · Maximum 5 MB</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={ocrLoading}
              onChange={event => {
                const file = event.target.files?.[0] || null;
                setOcrFiles(previous => ({ ...previous, [target]: file }));
                setOcrError("");
                setOcrMessage("");
                setOcrText("");
                setOcrProgress(0);
                event.target.value = "";
              }}
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => scanEmployeeDocument(target)}
            disabled={!selectedFile || ocrLoading}
            className={primaryButton}
          >
            {isThisLoading ? (
              <>
                <LoaderCircle size={16} className="animate-spin" /> Scanning...
              </>
            ) : (
              <>
                <ScanText size={16} /> Scan and extract
              </>
            )}
          </button>

          {selectedFile && (
            <button
              type="button"
              disabled={ocrLoading}
              onClick={() => setOcrFiles(previous => ({ ...previous, [target]: null }))}
              className={secondaryButton}
            >
              Remove selected image
            </button>
          )}
        </div>

        {isThisLoading && (
          <div className="mt-4">
            <div className="mb-2 flex justify-between text-xs font-medium text-slate-600">
              <span>Recognizing document text...</span>
              <span>{ocrProgress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-indigo-100">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all"
                style={{ width: `${ocrProgress}%` }}
              />
            </div>
          </div>
        )}

        {ocrError && ocrErrorTarget === target && (
          <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {ocrError}
          </div>
        )}

        {ocrMessage && ocrMessageTarget === target && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
            <span>{ocrMessage}</span>
          </div>
        )}

        {ocrText && ocrMessageTarget === target && (
          <details className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">
              View recognized text
            </summary>
            <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              {ocrText}
            </pre>
          </details>
        )}

        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          OCR only reads visible text. It does not verify identity or authenticate the document. Review every extracted value and tick Verified manually only after checking the source. Use masked Aadhaar images; the form stores only the last four digits when a full 12-digit number is detected.
        </p>
      </div>
    );
  };

  const sectionGrid = children => (
    <div className="grid gap-5 sm:grid-cols-2">{children}</div>
  );

  // ------------------------------------------------
  // EMPLOYEE CARD
  // ------------------------------------------------

  const EmployeeCard = ({ employee }) => {
    const name = employee.user?.name || getEmployeeName(employee);

    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={name} />

            <div className="min-w-0">
              <h3 className="truncate font-semibold text-slate-900">{name}</h3>
              <p className="truncate text-xs text-slate-500">{employee.employeeId}</p>
            </div>
          </div>

          <StatusBadge value={employee.employmentStatus} />
        </div>

        <div className="my-4 space-y-2.5 border-y border-slate-100 py-4 text-sm text-slate-500">
          <p className="flex items-center gap-2">
            <Building2 size={15} className="text-indigo-500" />
            {employee.department || "-"}
          </p>

          <p className="flex items-center gap-2">
            <BriefcaseBusiness size={15} className="text-indigo-500" />
            {employee.designation || "-"}
          </p>

          <p className="flex items-center gap-2 truncate">
            <Mail size={15} className="text-indigo-500" />
            {employee.user?.email || "-"}
          </p>

          <p className="flex items-center gap-2">
            <Phone size={15} className="text-indigo-500" />
            {employee.phone || "-"}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => openPreview(employee)}
            className="text-sm font-semibold text-indigo-600 hover:text-indigo-800"
          >
            View profile
          </button>

          {isAdmin && <EmployeeActions employee={employee} compact />}
        </div>
      </div>
    );
  };

  // ==================================================
  // MAIN UI
  // ==================================================

  const currentTabIndex = FORM_TABS.findIndex(tab => tab.id === activeTab);

  return (
    <div className="min-h-screen space-y-7 bg-slate-50/50 pb-8">
      {inviteFor && <InviteLinkDialog employee={inviteFor} onClose={() => setInviteFor(null)} />}
      {/* PAGE HEADER */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm text-indigo-600">
            <Users size={16} />
            <span className="font-semibold">Human Resource Management</span>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            {isManager ? "My Team" : "Employee Directory"}
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Manage employee information, records and organizational details.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setReloadKey(key => key + 1)}
            className={secondaryButton}
            disabled={loading}
          >
            <RotateCcw size={16} />
            Refresh
          </button>

          <button
            type="button"
            onClick={exportEmployeesCsv}
            className={secondaryButton}
            disabled={!data.items.length}
          >
            <Download size={16} />
            Export CSV
          </button>

          {isAdmin && (
            <button type="button" onClick={() => navigate("/employees/new")} className={primaryButton}>
              <Plus size={18} />
              Add employee
            </button>
          )}
        </div>
      </div>

      {/* STATISTICS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total employees"
          value={data.total}
          description="Matching employee records"
          icon={Users}
          color="indigo"
        />

        <StatCard
          title="Active employees"
          value={statistics.active}
          description="On the current page"
          icon={UserCheck}
          color="emerald"
        />

        <StatCard
          title="On probation"
          value={statistics.probation}
          description="On the current page"
          icon={Clock}
          color="amber"
        />

        <StatCard
          title="Inactive employees"
          value={statistics.inactive}
          description="Inactive or terminated on this page"
          icon={UserMinus}
          color="rose"
        />
      </div>

      {/* SEARCH AND FILTERS */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-slate-800">Employee directory</h2>
            <p className="mt-1 text-xs text-slate-500">Search and filter employee records.</p>
          </div>

          <Filter size={19} className="text-indigo-500" />
        </div>

        <form onSubmit={applySearch}>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_200px_190px_auto_auto]">
            <div className="relative">
              <Search
                size={17}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />

              <input
                aria-label="Search employees"
                placeholder="Search name, email or employee ID..."
                className={`${inputClass} mt-0 pl-10`}
                value={searchInput}
                onChange={event => setSearchInput(event.target.value)}
              />
            </div>

            <input
              aria-label="Department filter"
              placeholder="Department"
              className={`${inputClass} mt-0`}
              value={filterInput.department}
              onChange={event =>
                setFilterInput(previous => ({
                  ...previous,
                  department: event.target.value,
                }))
              }
            />

            <select
              aria-label="Status filter"
              className={`${inputClass} mt-0`}
              value={filterInput.status}
              onChange={event =>
                setFilterInput(previous => ({
                  ...previous,
                  status: event.target.value,
                }))
              }
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="probation">Probation</option>
              <option value="inactive">Inactive</option>
              <option value="terminated">Terminated</option>
            </select>

            <button type="submit" className={primaryButton}>
              <Search size={16} />
              Search
            </button>

            <button type="button" onClick={clearFilters} className={secondaryButton}>
              <RotateCcw size={15} />
              Reset
            </button>
          </div>
        </form>
      </div>

      {/* ERROR MESSAGE */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
            <X size={17} />
          </button>
        </div>
      )}

      {/* DIRECTORY TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-800">All employees</h2>
          <p className="text-sm text-slate-500">
            Showing {data.items.length} of {data.total} matching records
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`rounded-lg p-2 ${viewMode === "table" ? "bg-indigo-600 text-white" : "text-slate-500 hover:bg-slate-100"
              }`}
            aria-label="Table view"
          >
            <List size={18} />
          </button>

          <button
            type="button"
            onClick={() => setViewMode("grid")}
            className={`rounded-lg p-2 ${viewMode === "grid" ? "bg-indigo-600 text-white" : "text-slate-500 hover:bg-slate-100"
              }`}
            aria-label="Grid view"
          >
            <LayoutGrid size={18} />
          </button>
        </div>
      </div>

      {/* EMPLOYEE DIRECTORY */}
      {loading ? (
        <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white">
          <LoaderCircle size={32} className="animate-spin text-indigo-600" />
          <p className="mt-3 text-sm font-medium text-slate-500">Loading employee records...</p>
        </div>
      ) : data.items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-16 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-indigo-50 text-indigo-500">
            <Users size={30} />
          </div>

          <h3 className="mt-4 font-bold text-slate-800">No employees found</h3>

          <p className="mt-1 text-sm text-slate-500">Try changing your search or filter criteria.</p>

          <button
            type="button"
            onClick={clearFilters}
            className="mt-4 text-sm font-semibold text-indigo-600"
          >
            Clear all filters
          </button>
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map(employee => (
            <EmployeeCard key={employee._id} employee={employee} />
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-4 font-semibold">Employee</th>
                  <th className="px-5 py-4 font-semibold">Employee ID</th>
                  <th className="px-5 py-4 font-semibold">Department</th>
                  <th className="px-5 py-4 font-semibold">Designation</th>
                  <th className="px-5 py-4 font-semibold">Manager</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                  <th className="px-5 py-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {data.items.map(employee => {
                  const name = employee.user?.name || getEmployeeName(employee);

                  return (
                    <tr key={employee._id} className="transition hover:bg-indigo-50/40">
                      <td className="px-5 py-4">
                        <button
                          type="button"
                          onClick={() => openPreview(employee)}
                          className="flex items-center gap-3 text-left"
                        >
                          <Avatar name={name} />

                          <div>
                            <p className="font-semibold text-slate-800 hover:text-indigo-600">{name}</p>
                            <p className="mt-0.5 text-xs text-slate-500">{employee.user?.email || "-"}</p>
                          </div>
                        </button>
                      </td>

                      <td className="px-5 py-4 font-medium text-slate-600">{employee.employeeId || "-"}</td>
                      <td className="px-5 py-4 text-slate-600">{employee.department || "-"}</td>
                      <td className="px-5 py-4 text-slate-600">{employee.designation || "-"}</td>
                      <td className="px-5 py-4 text-slate-600">{employee.manager?.employeeId || "-"}</td>

                      <td className="px-5 py-4">
                        <StatusBadge value={employee.employmentStatus} />
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex justify-end">
                          <EmployeeActions employee={employee} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PAGINATION */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row">
        <p className="text-sm text-slate-500">
          Page <span className="font-bold text-slate-800">{query.page}</span> of{" "}
          <span className="font-bold text-slate-800">{data.pages || 1}</span>
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={query.page <= 1 || loading}
            onClick={() => setQuery(previous => ({ ...previous, page: previous.page - 1 }))}
            className={secondaryButton}
          >
            <ChevronLeft size={16} />
            Previous
          </button>

          <button
            type="button"
            disabled={query.page >= data.pages || loading}
            onClick={() => setQuery(previous => ({ ...previous, page: previous.page + 1 }))}
            className={secondaryButton}
          >
            Next
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* ==============================================
          CREATE / EDIT EMPLOYEE MODAL
      ============================================== */}

      {modal && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 backdrop-blur-sm sm:p-5">
          <form
            onSubmit={submit}
            encType="multipart/form-data"
            className="flex h-[min(94vh,920px)] max-h-[94vh] min-h-0 w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            {/* MODAL HEADER */}
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-7 sm:py-4">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-100 text-indigo-600 sm:h-11 sm:w-11">
                  {editingId ? <Pencil size={21} /> : <Plus size={23} />}
                </div>

                <div>
                  <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                    {editingId ? "Edit employee" : "Add new employee"}
                  </h2>

                  <p className="text-xs text-slate-500">
                    {editingId
                      ? "Update employee information and records."
                      : "Create an employee profile and account."}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeModal}
                disabled={saving || ocrLoading || bankOcrLoading}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close form"
              >
                <X size={21} />
              </button>
            </div>

            {/* TABS */}
            <div className="shrink-0 border-b border-slate-200 bg-slate-50/80 px-3 py-3 sm:px-5">
              <div className="grid grid-cols-4 gap-1 sm:flex sm:justify-between sm:gap-2">
                {FORM_TABS.map((tab, index) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  const completed = currentTabIndex > index;

                  return (
                    <button
                      type="button"
                      key={tab.id}
                      onClick={() => {
                        setActiveTab(tab.id);
                        setFormError("");
                      }}
                      disabled={saving}
                      className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-center transition sm:flex-1 sm:flex-row sm:gap-2 sm:px-2 sm:py-3 ${active
                          ? "border-indigo-200 bg-indigo-100 text-indigo-700 shadow-sm"
                          : completed
                            ? "border-transparent bg-white text-indigo-600 hover:bg-indigo-50"
                            : "border-transparent text-slate-500 hover:bg-white hover:text-indigo-600"
                        }`}
                    >
                      <Icon size={17} className="shrink-0" />
                      <span className="truncate text-[10px] font-semibold sm:text-xs">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* PROGRESS */}
              <div className="mt-3 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                    style={{ width: `${((currentTabIndex + 1) / FORM_TABS.length) * 100}%` }}
                  />
                </div>

                <span className="shrink-0 text-[11px] font-medium text-slate-500">
                  {currentTabIndex + 1} of {FORM_TABS.length}
                </span>
              </div>
            </div>

            {/* FORM ERROR */}
            {formError && (
              <div
                role="alert"
                className="mx-4 mt-3 shrink-0 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 sm:mx-7"
              >
                {formError}
              </div>
            )}

            {/* TAB CONTENT */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-7 sm:py-7">
              <div className="mx-auto w-full max-w-5xl">
                {/* ACCOUNT TAB */}
                {activeTab === "account" && (
                  <div>
                    <SectionHeading
                      title="Account information"
                      description="Set up employee login credentials and account permissions."
                    />

                    {editingId ? (
                      <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-5">
                        <div className="flex items-center gap-3">
                          <ShieldCheck className="text-indigo-600" size={25} />
                          <div>
                            <p className="font-semibold text-indigo-900">Account already created</p>
                            <p className="text-sm text-indigo-700">Work email: {form.email}</p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      sectionGrid(
                        <>
                          {field("Work email", "email", { type: "email", required: true })}
                          {field("Password", "password", {
                            type: "password",
                            required: true,
                            minLength: 8,
                          })}
                          {selectField("Account role", "role", [
                            { value: "employee", label: "Employee" },
                            { value: "manager", label: "Manager" },
                          ])}
                        </>
                      )
                    )}
                  </div>
                )}

                {/* PERSONAL TAB */}
                {activeTab === "personal" && (
                  <div>
                    <SectionHeading
                      title="Personal information"
                      description="Scan a PAN card or masked Aadhaar front image, then review and verify the extracted details."
                    />

                    {renderOCRPanel(
                      "identity",
                      "Identity document OCR",
                      "Upload the front of a PAN card or a masked Aadhaar card. OCR will fill only fields that are currently empty.",
                      identityDocumentType,
                      setIdentityDocumentType,
                      ["PAN Card", "Aadhaar Card (Masked)"]
                    )}

                    {sectionGrid(
                      <>
                        {verifiedField("First name", "personal.firstName", { required: true })}
                        {verifiedField("Middle name", "personal.middleName")}
                        {verifiedField("Last name", "personal.lastName", { required: true })}
                        {verifiedField("Date of birth", "personal.dateOfBirth", { type: "date" })}
                        <div>
                          <label className={labelClass}>Age</label>
                          <input
                            className={`${inputClass} bg-slate-50`}
                            value={
                              calculateAge(form.personal.dateOfBirth)
                                ? `${calculateAge(form.personal.dateOfBirth)} years`
                                : "Calculated from date of birth"
                            }
                            readOnly
                          />
                          <p className="mt-1 text-xs text-slate-400">
                            Age updates automatically when date of birth changes.
                          </p>
                        </div>
                        <div>
                          <SelectField
                            label="Gender"
                            value={form.personal.gender}
                            onChange={value => updateField("personal.gender", value)}
                            options={[
                              { value: "", label: "Select gender" },
                              { value: "Male", label: "Male" },
                              { value: "Female", label: "Female" },
                              { value: "Other", label: "Other" },
                            ]}
                          />
                          <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                            <input
                              type="checkbox"
                              checked={Boolean(verifiedFields["personal.gender"])}
                              onChange={event =>
                                setVerifiedFields(previous => ({
                                  ...previous,
                                  "personal.gender": event.target.checked,
                                }))
                              }
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                            />
                            Verified manually
                          </label>
                        </div>
                        {field("Nationality", "personal.nationality")}
                        {field("Blood group", "personal.bloodGroup")}
                        {selectField("Marital status", "personal.maritalStatus", [
                          { value: "", label: "Select status" },
                          { value: "Single", label: "Single" },
                          { value: "Married", label: "Married" },
                          { value: "Divorced", label: "Divorced" },
                          { value: "Widowed", label: "Widowed" },
                        ])}
                        {verifiedField("PAN number", "personal.panNumber")}
                        {verifiedField("Aadhaar (only the last 4 digits are kept)", "personal.aadhaarNumber", {
                          placeholder: "XXXX XXXX 1234",
                          onChange: value => updateField("personal.aadhaarNumber", aadhaarFieldValue(value)),
                        })}
                        {field("Voter ID", "personal.voterIdNumber")}
                        {field("Passport number", "personal.passportNumber")}
                      </>
                    )}
                  </div>
                )}

                {/* ADDRESS TAB */}
                {activeTab === "address" && (
                  <div className="space-y-7">
                    <SectionHeading
                      title="Address information"
                      description="Scan the back of a masked Aadhaar card or another address proof. OCR fills the current address only."
                    />

                    {renderOCRPanel(
                      "address",
                      "Address document OCR",
                      "Upload the back of a masked Aadhaar card or another address proof. Check the extracted address fields before saving.",
                      addressDocumentType,
                      setAddressDocumentType,
                      ["Aadhaar Card (Masked)", "Address Proof"]
                    )}

                    <div>
                      <SectionHeading title="Current address" />
                      {addressFields("currentAddress")}
                      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                        <input
                          type="checkbox"
                          checked={Boolean(verifiedFields["contact.currentAddress"])}
                          onChange={event =>
                            setVerifiedFields(previous => ({
                              ...previous,
                              "contact.currentAddress": event.target.checked,
                            }))
                          }
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        Address verified manually
                      </label>
                    </div>

                    <div>
                      <SectionHeading title="Permanent address" />
                      {addressFields("permanentAddress")}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setForm(previous => ({
                          ...previous,
                          contact: {
                            ...previous.contact,
                            permanentAddress: { ...previous.contact.currentAddress },
                          },
                        }));
                        setAddressKey(key => key + 1);
                      }}
                      className="text-sm font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      Copy current address to permanent address
                    </button>
                  </div>
                )}

                {/* EMPLOYMENT TAB */}
                {activeTab === "employment" && (
                  <div>
                    <SectionHeading
                      title="Employment information"
                      description="Configure the employee's job details, reporting structure and employment status."
                    />

                    {editingId && <LockedOrgNote />}

                    {sectionGrid(
                      <>
                        {field("Employee ID", "employeeId", { required: true })}
                        {field("Phone number", "phone", { type: "tel" })}
                        {field("Department", "department", { required: !editingId, disabled: Boolean(editingId) })}
                        {field("Designation", "designation", { disabled: Boolean(editingId) })}
                        {field("Joining date", "joiningDate", { type: "date", required: true })}

                        {selectField("Employment type", "employmentType", [
                          { value: "Full-time", label: "Full-time" },
                          { value: "Part-time", label: "Part-time" },
                          { value: "Contract", label: "Contract" },
                          { value: "Intern", label: "Intern" },
                          { value: "Temporary", label: "Temporary" },
                        ])}

                        {field("Work location", "workLocation")}
                        {field("Probation months", "probationMonths", { type: "number", min: 0 })}
                        {field("Salary", "salary", { type: "number", min: 0 })}

                        <SelectField
                          label="Reporting manager"
                          value={form.manager}
                          onChange={value => updateField("manager", value)}
                          required={form.role === "employee"}
                          disabled={Boolean(editingId)}
                          options={[
                            {
                              value: "",
                              label:
                                form.role === "employee"
                                  ? "Select reporting manager"
                                  : "No manager (top-level manager)",
                            },
                            ...managers
                              .filter(manager => manager._id !== editingId)
                              .map(manager => ({
                                value: manager._id,
                                label: `${manager.user?.name || getEmployeeName(manager)} (${manager.employeeId})`,
                              })),
                          ]}
                        />

                        {editingId && (
                          <SelectField
                            label="Employment status (changes through the lifecycle)"
                            value={form.employmentStatus}
                            onChange={() => {}}
                            disabled
                            options={[
                              { value: "active", label: "Active" },
                              { value: "probation", label: "Probation" },
                              { value: "inactive", label: "Inactive" },
                              { value: "terminated", label: "Terminated" },
                            ]}
                          />
                        )}
                      </>
                    )}
                  </div>
                )}
                {/* REPORTING TAB */}
                {activeTab === "reporting" && (
                  <div>
                    <SectionHeading
                      title="Reporting hierarchy"
                      description="Assign functional, project and site managers in addition to the primary reporting manager."
                    />

                    {editingId && <LockedOrgNote />}

                    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                      <SelectField
                        label="Functional manager"
                        disabled={Boolean(editingId)}
                        value={form.functionalManager}
                        onChange={value =>
                          updateField("functionalManager", value)
                        }
                        options={[
                          { value: "", label: "No functional manager" },
                          ...managers
                            .filter(manager => manager._id !== editingId)
                            .map(manager => ({
                              value: manager._id,
                              label: `${manager.user?.name || getEmployeeName(manager)} (${manager.employeeId})`,
                            })),
                        ]}
                      />

                      <SelectField
                        label="Site manager"
                        disabled={Boolean(editingId)}
                        value={form.siteManager}
                        onChange={value =>
                          updateField("siteManager", value)
                        }
                        options={[
                          { value: "", label: "No site manager" },
                          ...managers
                            .filter(manager => manager._id !== editingId)
                            .map(manager => ({
                              value: manager._id,
                              label: `${manager.user?.name || getEmployeeName(manager)} (${manager.employeeId})`,
                            })),
                        ]}
                      />
                    </div>

                    <div className="mt-7">
                      <h3 className="mb-2 text-sm font-semibold text-slate-800">
                        Project managers
                      </h3>

                      <p className="mb-4 text-sm text-slate-500">
                        Select one or more managers responsible for this employee's projects.
                      </p>

                      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
                        {managers
                          .filter(manager => manager._id !== editingId)
                          .map(manager => (
                            <label
                              key={manager._id}
                              className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-slate-50"
                            >
                              <input
                                type="checkbox"
                                disabled={Boolean(editingId)}
                                checked={form.projectManagers.includes(manager._id)}
                                onChange={event => {
                                  const selected = event.target.checked;

                                  updateField(
                                    "projectManagers",
                                    selected
                                      ? [...form.projectManagers, manager._id]
                                      : form.projectManagers.filter(
                                        id => id !== manager._id
                                      )
                                  );
                                }}
                                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                              />

                              <span className="text-sm text-slate-700">
                                {manager.user?.name || getEmployeeName(manager)}
                                <span className="ml-1 text-xs text-slate-400">
                                  ({manager.employeeId})
                                </span>
                              </span>
                            </label>
                          ))}

                        {managers.filter(manager => manager._id !== editingId).length === 0 && (
                          <p className="text-sm text-slate-500">
                            No other active managers available.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* CONTACT TAB */}
                {activeTab === "contact" && (
                  <div>
                    <SectionHeading
                      title="Contact information"
                      description="Personal email and alternate contact details."
                    />
                    {sectionGrid(
                      <>
                        {field("Personal email", "contact.personalEmail", { type: "email" })}
                        {field("Alternate phone", "contact.alternatePhone", { type: "tel" })}
                      </>
                    )}
                  </div>
                )}

                {/* BANK TAB */}
                {activeTab === "bank" && (
                  <div>
                    <SectionHeading
                      title="Bank information"
                      description="Upload a cancelled cheque or bank passbook to automatically extract banking details."
                    />

                    {/* BANK DOCUMENT OCR */}
                    <div className="mb-6 rounded-2xl border border-blue-200 bg-blue-50/50 p-5">
                      <div className="flex items-center gap-2">
                        <FileText size={19} className="text-blue-700" />
                        <h3 className="font-semibold text-slate-800">Bank document OCR</h3>
                      </div>

                      <p className="mt-1 text-sm text-slate-600">
                        Upload a cancelled cheque or bank passbook. OCR will attempt to extract the available banking information.
                      </p>

                      <div className="mt-4">
                        <label className="mb-2 block text-sm font-medium text-slate-700">Document type</label>

                        <select
                          value={bankOcrDocumentType}
                          onChange={e => setBankOcrDocumentType(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
                        >
                          <option value="Cancelled Cheque">Cancelled Cheque</option>
                          <option value="Bank Passbook">Bank Passbook</option>
                        </select>
                      </div>

                      <div className="mt-4 rounded-xl border-2 border-dashed border-blue-300 bg-white p-5 text-center">
                        <input
                          id="bankOcrUpload"
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={e => {
                            const file = e.target.files?.[0];

                            setBankOcrFile(file || null);
                            setBankOcrError("");
                            setBankOcrMessage("");
                            setBankOcrText("");
                          }}
                        />

                        <label htmlFor="bankOcrUpload" className="flex cursor-pointer flex-col items-center">
                          <Upload size={30} className="text-blue-600" />

                          <span className="mt-2 text-sm font-semibold text-slate-800">Choose bank document</span>

                          <span className="mt-1 text-xs text-slate-500">JPG, PNG or WEBP · Maximum 5 MB</span>
                        </label>

                        {bankOcrFile && (
                          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-left">
                            <div className="flex min-w-0 items-center gap-2">
                              <FileText size={20} className="shrink-0 text-blue-600" />

                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-slate-800">{bankOcrFile.name}</p>

                                <p className="text-xs text-slate-500">
                                  {(bankOcrFile.size / (1024 * 1024)).toFixed(2)} MB
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setBankOcrFile(null);
                                setBankOcrError("");
                                setBankOcrMessage("");
                                setBankOcrText("");

                                const input = document.getElementById("bankOcrUpload");
                                if (input) input.value = "";
                              }}
                              className="rounded-lg p-2 text-red-500 hover:bg-red-50"
                              aria-label="Remove selected document"
                            >
                              <X size={17} />
                            </button>
                          </div>
                        )}
                      </div>

                      {bankOcrError && (
                        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                          {bankOcrError}
                        </div>
                      )}

                      {bankOcrLoading && (
                        <div className="mt-4">
                          <div className="mb-2 flex justify-between text-xs text-slate-600">
                            <span>Scanning bank document...</span>
                            <span>{bankOcrProgress}%</span>
                          </div>

                          <div className="h-2 overflow-hidden rounded-full bg-blue-100">
                            <div
                              className="h-full rounded-full bg-blue-600 transition-all"
                              style={{ width: `${bankOcrProgress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {bankOcrMessage && (
                        <div className="mt-3 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
                          {bankOcrMessage}
                        </div>
                      )}

                      {bankOcrText && (
                        <details className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
                          <summary className="cursor-pointer text-sm font-semibold text-slate-700">
                            View recognized text
                          </summary>
                          <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                            {bankOcrText}
                          </pre>
                        </details>
                      )}

                      <button
                        type="button"
                        onClick={scanBankDocument}
                        disabled={!bankOcrFile || bankOcrLoading}
                        className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <ScanText size={17} />
                        {bankOcrLoading ? "Scanning document..." : "Extract Bank Details"}
                      </button>

                      <p className="mt-3 text-xs leading-relaxed text-slate-500">
                        OCR results are suggestions, not bank-account verification. Check every extracted value against the original document.
                      </p>
                    </div>

                    {/* BANK FIELDS */}
                    {sectionGrid(
                      <>
                        {field("Account holder name", "bank.accountHolderName")}
                        {field("Bank name", "bank.bankName")}
                        {field("Branch name", "bank.branchName")}
                        {field("Branch address", "bank.branchAddress")}
                        {field("Account number", "bank.accountNumber")}
                        {field("IFSC code", "bank.ifscCode")}

                        <div>
                          <label className={labelClass}>Confirm account number</label>

                          <input
                            type="password"
                            autoComplete="off"
                            value={confirmAccountNumber}
                            onChange={e => setConfirmAccountNumber(e.target.value)}
                            placeholder="Re-enter account number"
                            className={inputClass}
                          />

                          {confirmAccountNumber && (
                            <p
                              className={`mt-1 text-xs ${confirmAccountNumber === form.bank.accountNumber
                                  ? "text-green-600"
                                  : "text-red-600"
                                }`}
                            >
                              {confirmAccountNumber === form.bank.accountNumber
                                ? "Account numbers match"
                                : "Account numbers do not match"}
                            </p>
                          )}
                        </div>

                        {selectField("Account type", "bank.accountType", [
                          { value: "", label: "Select account type" },
                          { value: "Savings", label: "Savings" },
                          { value: "Current", label: "Current" },
                        ])}
                      </>
                    )}

                    <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                      <div className="flex items-center gap-2 font-semibold">
                        <ShieldCheck size={17} />
                        Sensitive information
                      </div>

                      <p className="mt-1 text-xs leading-relaxed">
                        Bank account details should only be entered and viewed by authorized users. OCR does not verify account ownership.
                      </p>
                    </div>
                  </div>
                )}

                {/* EDUCATION TAB */}
                {activeTab === "education" && (
                  <div className="space-y-6">
                    <SectionHeading
                      title="Education details"
                      description="Record the employee's academic history by education type, or mark it as not applicable."
                    />

                    {/* NOT APPLICABLE */}
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition ${form.educationNotApplicable
                          ? "border-indigo-300 bg-indigo-50"
                          : "border-slate-200 bg-white hover:border-indigo-200"
                        }`}
                    >
                      <input
                        type="checkbox"
                        checked={form.educationNotApplicable}
                        onChange={event => toggleEducationNotApplicable(event.target.checked)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div>
                        <p className="text-sm font-semibold text-slate-800">Not applicable</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Select this if the employee has not completed any formal education. Existing qualification entries will be cleared.
                        </p>
                      </div>
                    </label>

                    {form.educationNotApplicable ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                        <GraduationCap size={30} className="mx-auto text-slate-400" />
                        <p className="mt-2 text-sm font-semibold text-slate-700">
                          Education marked as not applicable
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Untick the box above to add qualifications.
                        </p>
                      </div>
                    ) : (
                      <>
                        {/* HIGHEST QUALIFICATION */}
                        {(() => {
                          const highest = getHighestEducation(form.education);
                          if (!highest) return null;
                          const meta = getLevelMeta(highest.level || inferEducationLevel(highest.qualification));

                          return (
                            <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                              <div className="rounded-xl bg-emerald-100 p-2.5 text-emerald-700">
                                <Award size={20} />
                              </div>
                              <div>
                                <p className="text-xs font-medium text-emerald-700">
                                  Highest completed qualification
                                </p>
                                <p className="text-sm font-bold text-emerald-900">
                                  {highest.qualification || meta?.label}
                                  {meta && (
                                    <span className="ml-2 font-medium text-emerald-700">· {meta.label}</span>
                                  )}
                                </p>
                              </div>
                            </div>
                          );
                        })()}

                        {/* QUICK ADD BY EDUCATION TYPE */}
                        <div>
                          <p className="mb-2 text-sm font-medium text-slate-700">Add by education type</p>
                          <div className="flex flex-wrap gap-2">
                            {EDUCATION_LEVELS.map(level => {
                              const count = form.education.filter(item => item.level === level.value).length;

                              return (
                                <button
                                  key={level.value}
                                  type="button"
                                  title={level.hint}
                                  onClick={() => addEducation(level.value)}
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${count
                                      ? "border-indigo-200 bg-indigo-100 text-indigo-700"
                                      : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50"
                                    }`}
                                >
                                  {count ? <CheckCircle2 size={13} /> : <Plus size={13} />}
                                  {level.label}
                                  {count > 1 && <span>({count})</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* QUALIFICATION CARDS */}
                        <div className="space-y-4">
                          {form.education.map((education, index) => {
                            const levelMeta = getLevelMeta(education.level);
                            const listId = `qualification-options-${index}`;

                            return (
                              <div
                                key={index}
                                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5"
                              >
                                <div className="mb-4 flex items-center justify-between">
                                  <div className="flex items-center gap-2">
                                    <div className="rounded-lg bg-indigo-100 p-2 text-indigo-600">
                                      <GraduationCap size={19} />
                                    </div>
                                    <div>
                                      <h4 className="font-semibold text-slate-800">
                                        Qualification {index + 1}
                                      </h4>
                                      {levelMeta && (
                                        <p className="text-xs text-slate-500">{levelMeta.hint}</p>
                                      )}
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => removeEducation(index)}
                                    className="rounded-lg p-2 text-red-500 hover:bg-red-50"
                                    aria-label="Remove qualification"
                                  >
                                    <Trash2 size={17} />
                                  </button>
                                </div>

                                <div className="grid gap-4 sm:grid-cols-2">
                                  <SelectField
                                    label="Education type"
                                    value={education.level}
                                    onChange={value => updateEducation(index, "level", value)}
                                    options={[
                                      { value: "", label: "Select education type" },
                                      ...EDUCATION_LEVELS.map(level => ({
                                        value: level.value,
                                        label: level.label,
                                      })),
                                    ]}
                                  />

                                  <label className={labelClass}>
                                    Qualification / Degree
                                    <input
                                      className={inputClass}
                                      list={listId}
                                      value={education.qualification}
                                      onChange={event =>
                                        updateEducation(index, "qualification", event.target.value)
                                      }
                                      placeholder={
                                        levelMeta
                                          ? `e.g. ${levelMeta.qualifications[0]}`
                                          : "Select education type first"
                                      }
                                    />
                                    <datalist id={listId}>
                                      {(levelMeta?.qualifications || []).map(q => (
                                        <option key={q} value={q} />
                                      ))}
                                    </datalist>
                                  </label>

                                  <Field
                                    label="Institution"
                                    value={education.institution}
                                    onChange={value => updateEducation(index, "institution", value)}
                                  />

                                  <Field
                                    label="Board / University"
                                    value={education.boardOrUniversity}
                                    onChange={value => updateEducation(index, "boardOrUniversity", value)}
                                  />

                                  <Field
                                    label="Specialization / Stream"
                                    value={education.specialization}
                                    onChange={value => updateEducation(index, "specialization", value)}
                                  />

                                  <SelectField
                                    label="Status"
                                    value={education.status}
                                    onChange={value => updateEducation(index, "status", value)}
                                    options={EDUCATION_STATUS.map(status => ({
                                      value: status,
                                      label: status,
                                    }))}
                                  />

                                  <Field
                                    label="Start year"
                                    type="number"
                                    min={1950}
                                    max={new Date().getFullYear()}
                                    value={education.startYear}
                                    onChange={value => updateEducation(index, "startYear", value)}
                                  />

                                  <Field
                                    label={
                                      education.status === "Pursuing"
                                        ? "Expected completion year"
                                        : "Passing year"
                                    }
                                    type="number"
                                    min={1950}
                                    max={new Date().getFullYear() + 10}
                                    value={education.passingYear}
                                    onChange={value => updateEducation(index, "passingYear", value)}
                                  />

                                  <SelectField
                                    label="Grading system"
                                    value={education.gradeType}
                                    onChange={value => updateEducation(index, "gradeType", value)}
                                    options={GRADE_TYPES.map(type => ({ value: type, label: type }))}
                                  />

                                  <Field
                                    label={
                                      education.gradeType === "Percentage"
                                        ? "Percentage (%)"
                                        : education.gradeType
                                    }
                                    value={education.marks}
                                    onChange={value => updateEducation(index, "marks", value)}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <button type="button" onClick={() => addEducation("")} className={secondaryButton}>
                          <Plus size={16} />
                          Add another qualification
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* ADDITIONAL TAB */}
                {activeTab === "additional" && (
                  <div className="space-y-8">
                    <div>
                      <SectionHeading title="Emergency contact" />

                      {sectionGrid(
                        <>
                          {field("Contact name", "emergencyContact.name")}
                          {field("Relationship", "emergencyContact.relationship")}
                          {field("Phone", "emergencyContact.phone", { type: "tel" })}
                          {field("Alternate phone", "emergencyContact.alternatePhone", { type: "tel" })}
                        </>
                      )}
                    </div>

                    <div>
                      <SectionHeading title="Previous employment" />

                      {sectionGrid(
                        <>
                          {field("Company name", "previousEmployment.companyName")}
                          {field("Previous designation", "previousEmployment.designation")}
                          {field("Experience (years)", "previousEmployment.experienceYears", {
                            type: "number",
                            min: 0,
                          })}
                        </>
                      )}
                    </div>

                    <div>
                      <SectionHeading title="Social media profiles" />

                      {sectionGrid(
                        <>
                          {field("Facebook", "socialMedia.facebook")}
                          {field("LinkedIn", "socialMedia.linkedin")}
                          {field("Instagram", "socialMedia.instagram")}
                          {field("YouTube", "socialMedia.youtube")}
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* DOCUMENTS TAB */}
                {activeTab === "documents" && (
                  <div className="space-y-6">
                    <SectionHeading
                      title="Profile picture and documents"
                      description="Upload the employee's photograph and supporting documents."
                    />

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                      <p className="font-semibold text-slate-800">Identity and address OCR</p>
                      <p className="mt-1 text-xs leading-relaxed">
                        Use the Personal and Address tabs to scan identity and address documents. Each uploaded scan is automatically added to the employee documents with its selected document type. OCR is not identity verification; Aadhaar OTP verification is intentionally not implemented in this client form.
                      </p>
                    </div>

                    {/* PROFILE PICTURE */}
                    <div className="rounded-2xl border border-dashed border-indigo-200 bg-indigo-50/40 p-6">
                      <div className="flex flex-col items-center text-center">
                        <div className="mb-3 rounded-2xl bg-indigo-100 p-4 text-indigo-600">
                          <UserRound size={30} />
                        </div>

                        <h4 className="font-semibold text-slate-800">Employee profile picture</h4>

                        <p className="mt-1 text-xs text-slate-500">JPG, PNG or WEBP. Maximum 5 MB.</p>

                        <label className="mt-4 cursor-pointer rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-indigo-600 hover:bg-indigo-50">
                          <span className="inline-flex items-center gap-2">
                            <Upload size={16} />
                            Choose picture
                          </span>

                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={event =>
                              setFiles(previous => ({
                                ...previous,
                                profilePicture: event.target.files?.[0] || null,
                              }))
                            }
                          />
                        </label>

                        {files.profilePicture && (
                          <p className="mt-3 text-xs font-medium text-indigo-700">
                            {files.profilePicture.name}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* EMPLOYEE DOCUMENTS */}
                    <div>
                      <SectionHeading
                        title="Employee documents"
                        description="Select a document category and upload one or more files."
                      />

                      <div className="space-y-4">
                        <SelectField
                          label="Document type"
                          value={files.documentType}
                          onChange={value =>
                            setFiles(previous => ({ ...previous, documentType: value }))
                          }
                          options={DOCUMENT_TYPES.map(type => ({ value: type, label: type }))}
                        />

                        <label className="flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-7 text-center transition hover:border-indigo-300 hover:bg-indigo-50/50">
                          <Upload size={28} className="text-indigo-500" />

                          <span className="mt-3 text-sm font-semibold text-slate-700">
                            Click to upload documents
                          </span>

                          <span className="mt-1 text-xs text-slate-400">
                            PDF, JPG, PNG or WEBP. Maximum 5 MB per file.
                          </span>

                          <input
                            type="file"
                            multiple
                            accept=".pdf,.jpg,.jpeg,.png,.webp"
                            className="hidden"
                            onChange={event => {
                              const selectedFiles = Array.from(event.target.files || []);

                              setFiles(previous => {
                                const documents = [...previous.documents];
                                const documentTypes = [...(previous.documentTypes || [])];

                                selectedFiles.forEach(file => {
                                  const exists = documents.some(
                                    existing =>
                                      existing.name === file.name &&
                                      existing.size === file.size &&
                                      existing.lastModified === file.lastModified
                                  );

                                  if (!exists) {
                                    documents.push(file);
                                    documentTypes.push(previous.documentType || "Other");
                                  }
                                });

                                return { ...previous, documents, documentTypes };
                              });

                              event.target.value = "";
                            }}
                          />
                        </label>

                        {files.documents.length > 0 && (
                          <div className="space-y-2 rounded-xl border border-slate-200 p-4">
                            <p className="text-sm font-semibold text-slate-700">
                              Selected documents ({files.documents.length})
                            </p>

                            {files.documents.map((file, index) => (
                              <div
                                key={`${file.name}-${file.lastModified}-${index}`}
                                className="flex items-center gap-3 rounded-lg bg-slate-50 p-3"
                              >
                                <FileText size={19} className="shrink-0 text-indigo-500" />

                                <span className="min-w-0 flex-1 truncate text-sm text-slate-600">
                                  {file.name}
                                  {files.documentTypes?.[index] ? ` · ${files.documentTypes[index]}` : ""}
                                </span>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setFiles(previous => ({
                                      ...previous,
                                      documents: previous.documents.filter((_, i) => i !== index),
                                      documentTypes: (previous.documentTypes || []).filter(
                                        (_, i) => i !== index
                                      ),
                                    }))
                                  }
                                  className="text-red-500 hover:text-red-700"
                                  aria-label="Remove document"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* MODAL FOOTER */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 shadow-[0_-4px_12px_rgba(15,23,42,0.04)] sm:px-7 sm:py-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goToTab(-1)}
                  disabled={saving || ocrLoading || currentTabIndex === 0}
                  className={secondaryButton}
                >
                  <ChevronLeft size={16} />
                  <span className="hidden sm:inline">Previous</span>
                </button>

                <button
                  type="button"
                  onClick={() => goToTab(1)}
                  disabled={saving || ocrLoading || currentTabIndex === FORM_TABS.length - 1}
                  className={secondaryButton}
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight size={16} />
                </button>
              </div>

              <div className="ml-auto flex gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving || ocrLoading || bankOcrLoading}
                  className={secondaryButton}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving || ocrLoading || bankOcrLoading}
                  className={primaryButton}
                >
                  {saving ? (
                    <>
                      <LoaderCircle size={17} className="animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save size={17} />
                      {editingId ? "Save changes" : "Create employee"}
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==============================================
          EMPLOYEE PROFILE PREVIEW
      ============================================== */}

      {previewModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="font-bold text-slate-900">Employee profile</h2>
                <p className="text-xs text-slate-500">Employee information and employment details</p>
              </div>

              <button
                type="button"
                onClick={() => setPreviewModal(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close preview"
              >
                <X size={20} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-7">
              {previewLoading ? (
                <div className="flex min-h-48 items-center justify-center">
                  <LoaderCircle size={30} className="animate-spin text-indigo-600" />
                </div>
              ) : previewEmployee ? (
                <div className="space-y-7">
                  <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-indigo-50 p-5">
                    <Avatar name={getEmployeeName(previewEmployee)} size="lg" />

                    <div className="min-w-0 flex-1">
                      <h3 className="text-xl font-bold text-slate-900">
                        {getEmployeeName(previewEmployee)}
                      </h3>

                      <p className="mt-1 text-sm text-slate-500">
                        {previewEmployee.designation || "Employee"}
                      </p>

                      <p className="mt-1 text-xs text-indigo-600">{previewEmployee.employeeId}</p>
                    </div>

                    <StatusBadge value={previewEmployee.employmentStatus} />
                  </div>

                  {/* SUMMARY CARDS */}
                  {(() => {
                    const { percent, missing } = getProfileCompleteness(previewEmployee);
                    const probationEnd = getProbationEnd(previewEmployee);
                    const highest = getHighestEducation(previewEmployee.education);

                    return (
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border border-slate-200 p-4">
                          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                            <CalendarClock size={14} /> Tenure
                          </p>
                          <p className="mt-1 text-sm font-bold text-slate-800">
                            {formatTenure(previewEmployee.joiningDate)}
                          </p>
                          {probationEnd && (
                            <p className="mt-0.5 text-xs text-slate-500">Probation ends {probationEnd}</p>
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-200 p-4">
                          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                            <Award size={14} /> Highest qualification
                          </p>
                          <p className="mt-1 text-sm font-bold text-slate-800">
                            {previewEmployee.educationNotApplicable
                              ? "Not applicable"
                              : highest?.qualification || "-"}
                          </p>
                        </div>

                        <div className="rounded-xl border border-slate-200 p-4">
                          <p className="text-xs font-medium text-slate-400">Profile completeness</p>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${percent >= 80 ? "bg-emerald-500" : "bg-amber-500"
                                }`}
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <p className="mt-1.5 text-xs text-slate-500" title={missing.join(", ")}>
                            {percent}%{missing.length ? ` · ${missing.length} missing` : " · complete"}
                          </p>
                        </div>
                      </div>
                    );
                  })()}

                  <div>
                    <SectionHeading title="Employment details" />

                    <div className="grid gap-4 sm:grid-cols-2">
                      {[
                        ["Department", previewEmployee.department],
                        ["Designation", previewEmployee.designation],
                        ["Employment type", previewEmployee.employmentType],
                        ["Work location", previewEmployee.workLocation],
                        [previewEmployee.originalJoiningDate ? "Rejoined on" : "Joining date", previewEmployee.joiningDate?.slice(0, 10)],
                        ...(previewEmployee.originalJoiningDate ? [["First joined on", previewEmployee.originalJoiningDate.slice(0, 10)]] : []),
                        ["Phone", previewEmployee.phone],
                        ["Email", previewEmployee.user?.email],
                        ["Reporting manager", previewEmployee.manager?.employeeId],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <p className="text-xs font-medium text-slate-400">{label}</p>
                          <p className="mt-1 text-sm font-semibold text-slate-700">{value || "-"}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {isAdmin && (
                    <div>
                      <SectionHeading title="Employment lifecycle" />
                      <EmploymentLifecycle
                        key={previewEmployee._id}
                        employeeId={previewEmployee._id}
                        canManage
                        onChanged={() => setReloadKey(key => key + 1)}
                      />
                    </div>
                  )}

                  {(isAdmin || isManager) && (
                    <div>
                      <SectionHeading title="Exit clearance" />
                      <ExitClearance key={previewEmployee._id} employeeId={previewEmployee._id} reloadKey={reloadKey} />
                    </div>
                  )}

                  {isAdmin && (
                    <div>
                      <SectionHeading title="History" />
                      <EmployeeHistory key={previewEmployee._id} employeeId={previewEmployee._id} reloadKey={reloadKey} />
                    </div>
                  )}

                  <div>
                    <SectionHeading title="Personal information" />

                    <div className="grid gap-4 sm:grid-cols-2">
                      {[
                        ["Date of birth", previewEmployee.personal?.dateOfBirth?.slice(0, 10)],
                        ["Gender", previewEmployee.personal?.gender],
                        ["Nationality", previewEmployee.personal?.nationality],
                        ["Blood group", previewEmployee.personal?.bloodGroup],
                        ["Marital status", previewEmployee.personal?.maritalStatus],
                        ["Personal email", previewEmployee.contact?.personalEmail],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <p className="text-xs font-medium text-slate-400">{label}</p>
                          <p className="mt-1 text-sm font-semibold text-slate-700">{value || "-"}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <SectionHeading title="Address information" />

                    <div className="grid gap-4 sm:grid-cols-2">
                      {[
                        ["Current address", previewEmployee.contact?.currentAddress],
                        ["Permanent address", previewEmployee.contact?.permanentAddress],
                      ].map(([label, address]) => (
                        <div key={label} className="rounded-xl border border-slate-200 p-4">
                          <h4 className="mb-2 text-sm font-semibold text-slate-800">{label}</h4>
                          <p className="text-sm text-slate-600">
                            {[
                              address?.addressLine,
                              address?.addressLine2,
                              address?.locality,
                              address?.city,
                              address?.district,
                              address?.state,
                              address?.country,
                              address?.pincode,
                            ]
                              .filter(Boolean)
                              .join(", ") || "-"}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <SectionHeading title="Education" />

                    {previewEmployee.educationNotApplicable ? (
                      <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
                        Education marked as not applicable.
                      </p>
                    ) : (previewEmployee.education || []).length === 0 ? (
                      <p className="text-sm text-slate-400">No education details available.</p>
                    ) : (
                      <div className="space-y-3">
                        {[...previewEmployee.education]
                          .sort(
                            (a, b) =>
                              (getLevelMeta(b.level || inferEducationLevel(b.qualification))?.rank || 0) -
                              (getLevelMeta(a.level || inferEducationLevel(a.qualification))?.rank || 0)
                          )
                          .map((item, index) => {
                            const meta = getLevelMeta(item.level || inferEducationLevel(item.qualification));

                            return (
                              <div key={item._id || index} className="rounded-xl border border-slate-200 p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h4 className="font-semibold text-slate-800">{item.qualification || "-"}</h4>

                                  <div className="flex gap-1.5">
                                    {meta && (
                                      <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                                        {meta.label}
                                      </span>
                                    )}
                                    {item.status === "Pursuing" && (
                                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                                        Pursuing
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <p className="mt-1 text-sm text-slate-500">
                                  {[item.institution, item.specialization].filter(Boolean).join(" · ") || "-"}
                                </p>

                                <p className="mt-1 text-xs text-slate-400">
                                  {[
                                    item.boardOrUniversity,
                                    item.startYear
                                      ? `${item.startYear} – ${item.passingYear || "Present"}`
                                      : item.passingYear,
                                    item.marks &&
                                    `${item.marks}${item.gradeType === "Percentage" || !item.gradeType
                                      ? "%"
                                      : ` ${item.gradeType}`
                                    }`,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                      <p className="flex items-center gap-2 text-sm font-semibold text-amber-800">
                        <ShieldCheck size={17} />
                        Restricted information
                      </p>

                      <p className="mt-1 text-xs text-amber-700">
                        Sensitive identification and banking information is managed through the authorized employee form.
                      </p>
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 p-4">
              {isAdmin && previewEmployee && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewModal(false);
                    openEdit(previewEmployee);
                  }}
                  className={primaryButton}
                >
                  <Pencil size={16} />
                  Edit employee
                </button>
              )}

              <button type="button" onClick={() => setPreviewModal(false)} className={secondaryButton}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}