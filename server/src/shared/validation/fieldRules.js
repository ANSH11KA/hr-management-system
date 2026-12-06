// Field rules for employee data, shared by the server and the client.
//
// The canonical file is server/src/shared/validation/fieldRules.js; the
// client has an identical copy at client/src/shared/fieldRules.js (Render
// and Vercel each build only their own folder). test/fieldRules.test.js
// fails if the two differ. Pure, no imports.
//
// Each rule:
//   clean(value)  what typing may leave in the field: blocks characters
//                 the field can't contain (digits in names, letters in
//                 numeric IDs), upper-cases codes, applies maxLength
//   check(value, ctx) -> "" | message   (ctx: { today: "YYYY-MM-DD", dob })
//   maxLength, inputMode               for the input element
//   normalize(value)                    what is stored (trimmed, compact)
// An empty value passes check(); "required" is decided by the form.

const str = (value) => (value === null || value === undefined ? "" : String(value));
const trim = (value) => str(value).trim();
const digitsOnly = (value) => str(value).replace(/\D/g, "");
const collapse = (value) => str(value).replace(/\s+/g, " ");

// ---------- dates ----------
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const isRealDate = (value) => {
  const m = DATE.exec(str(value));
  if (!m) return false;
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return date.getUTCFullYear() === +m[1] && date.getUTCMonth() === +m[2] - 1 && date.getUTCDate() === +m[3];
};
const addYears = (iso, years) => `${String(+iso.slice(0, 4) + years).padStart(4, "0")}${iso.slice(4)}`;
const addDays = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

// ---------- Verhoeff (Aadhaar check digit) ----------
const VD = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VP = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
export const verhoeffValid = (digits) => {
  if (!/^\d+$/.test(str(digits))) return false;
  let c = 0;
  str(digits).split("").reverse().forEach((d, i) => { c = VD[c][VP[i % 8][+d]]; });
  return c === 0;
};

// ---------- rule builders ----------
// blocked: a /g regex of the characters the field can't contain.
const textRule = ({ allowed: blocked, maxLength, min = 1, label, mustHaveLetter = true, extra }) => {
  // A non-global copy for testing (a /g regex keeps lastIndex between calls).
  const hasBlocked = new RegExp(blocked.source);
  return {
  maxLength,
  clean: (value) => collapse(str(value).replace(blocked, "")).replace(/^\s+/, "").slice(0, maxLength),
  normalize: (value) => collapse(trim(value)),
  check: (value) => {
    const v = collapse(trim(value));
    if (!v) return "";
    if (v.length < min) return `${label} is too short.`;
    if (v.length > maxLength) return `${label} must be at most ${maxLength} characters.`;
    if (hasBlocked.test(v)) return `${label} has characters it can't contain.`;
    if (mustHaveLetter && !/[A-Za-z]/.test(v)) return `${label} must contain letters.`;
    return extra ? extra(v) : "";
  },
  };
};

const digitsRule = ({ length, minLength = length, maxLength = length, label, pattern, patternMessage, extra }) => ({
  maxLength,
  inputMode: "numeric",
  clean: (value) => digitsOnly(value).slice(0, maxLength),
  normalize: (value) => digitsOnly(value),
  check: (value) => {
    const raw = trim(value);
    if (!raw) return "";
    if (/[^\d\s-]/.test(raw)) return `${label} can contain digits only.`;
    const v = digitsOnly(raw);
    if (v.length < minLength || v.length > maxLength) {
      return minLength === maxLength ? `${label} must be ${maxLength} digits.` : `${label} must be ${minLength} to ${maxLength} digits.`;
    }
    if (pattern && !pattern.test(v)) return patternMessage;
    return extra ? extra(v) : "";
  },
});

const codeRule = ({ maxLength, pattern, message, label, strip = /[^A-Za-z0-9]/g, extra }) => ({
  maxLength,
  clean: (value) => str(value).toUpperCase().replace(strip, "").slice(0, maxLength),
  normalize: (value) => str(value).toUpperCase().replace(/[\s-]/g, ""),
  check: (value) => {
    const v = str(value).toUpperCase().replace(/[\s-]/g, "");
    if (!v) return "";
    if (!pattern.test(v)) return message || `Enter a valid ${label}.`;
    return extra ? extra(v) : "";
  },
});

const numberRule = ({ min, max, decimals = 0, label, unit = "" }) => ({
  maxLength: String(max).length + (decimals ? decimals + 1 : 0),
  inputMode: decimals ? "decimal" : "numeric",
  clean: (value) => {
    let v = str(value).replace(decimals ? /[^\d.]/g : /\D/g, "");
    if (decimals) {
      const [whole, ...rest] = v.split(".");
      v = rest.length ? `${whole}.${rest.join("").slice(0, decimals)}` : whole;
    }
    return v.slice(0, String(max).length + (decimals ? decimals + 1 : 0));
  },
  normalize: (value) => (trim(value) === "" ? "" : Number(trim(value))),
  check: (value) => {
    const raw = trim(value);
    if (!raw) return "";
    const pattern = decimals ? new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`) : /^\d+$/;
    if (!pattern.test(raw)) return decimals ? `${label} must be a number with up to ${decimals} decimals.` : `${label} must be a whole number.`;
    const n = Number(raw);
    if (n < min || n > max) return `${label} must be between ${min.toLocaleString("en-IN")} and ${max.toLocaleString("en-IN")}${unit}.`;
    return "";
  },
});

// ---------- the rules ----------
// Names: letters, spaces, . ' - (no digits or other symbols).
const NAME_BLOCK = /[^A-Za-z\s.'-]/g;
// Places: letters, spaces, . ' - ( ) & , (no digits).
const PLACE_BLOCK = /[^A-Za-z\s.'()&,-]/g;
// Address lines: letters, digits, spaces and , . / # - ( ) & ' :
const ADDRESS_BLOCK = /[^A-Za-z0-9\s,./#()&':-]/g;
// Organisation names (company, account holder, portal, purpose): letters,
// digits, spaces and & . , ' ( ) - / + @
const ORG_BLOCK = /[^A-Za-z0-9\s&.,'()/+@-]/g;
// Designations: letters, spaces and . & , ( ) - / ' (no digits).
const DESIGNATION_BLOCK = /[^A-Za-z\s.&,()/'-]/g;
// Document and certificate numbers: letters, digits, spaces and / - .
const DOC_NUMBER_BLOCK = /[^A-Za-z0-9\s/.-]/g;

export const RULES = {
  name: textRule({ allowed: NAME_BLOCK, maxLength: 50, min: 1, label: "Name" }),
  place: textRule({ allowed: PLACE_BLOCK, maxLength: 60, min: 2, label: "This" }),
  address: textRule({ allowed: ADDRESS_BLOCK, maxLength: 200, min: 3, label: "Address" }),
  // A person's full name (signatory, contact person): as name, up to 100.
  fullName: textRule({ allowed: NAME_BLOCK, maxLength: 100, min: 2, label: "Name" }),
  orgName: textRule({ allowed: ORG_BLOCK, maxLength: 200, min: 2, label: "Name" }),
  designation: textRule({ allowed: DESIGNATION_BLOCK, maxLength: 100, min: 2, label: "Designation" }),
  // A bank branch's full address (from the IFSC lookup), up to 300.
  longAddress: textRule({ allowed: ADDRESS_BLOCK, maxLength: 300, min: 3, label: "Address" }),
  docNumber: textRule({
    allowed: DOC_NUMBER_BLOCK,
    maxLength: 60,
    label: "Number",
    mustHaveLetter: false,
    extra: (v) => (/[A-Za-z0-9]/.test(v) ? "" : "Number must contain letters or digits."),
  }),

  mobile: digitsRule({
    length: 10,
    label: "Mobile number",
    pattern: /^[6-9]\d{9}$/,
    patternMessage: "An Indian mobile number starts with 6, 7, 8 or 9.",
  }),

  email: {
    maxLength: 254,
    inputMode: "email",
    clean: (value) => str(value).replace(/\s/g, "").slice(0, 254),
    normalize: (value) => trim(value).toLowerCase(),
    check: (value) => {
      const v = trim(value);
      if (!v) return "";
      if (v.length > 254) return "Email must be at most 254 characters.";
      if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(v) || /\.\./.test(v)) return "Enter a valid email address.";
      return "";
    },
  },

  // Date of birth: a real date, 18 to 80 years old.
  dob: {
    maxLength: 10,
    clean: (value) => str(value).slice(0, 10),
    normalize: (value) => trim(value),
    check: (value, ctx = {}) => {
      const v = trim(value);
      if (!v) return "";
      if (!isRealDate(v)) return "Enter a valid date.";
      if (ctx.today && v > ctx.today) return "Date of birth can't be in the future.";
      if (ctx.today && v > addYears(ctx.today, -18)) return "The employee must be at least 18.";
      if (ctx.today && v < addYears(ctx.today, -80)) return "Check the year: that's more than 80 years ago.";
      return "";
    },
  },

  // Date of joining: a real date, at most 180 days ahead, not before the
  // employee turned 18, at most 50 years back.
  doj: {
    maxLength: 10,
    clean: (value) => str(value).slice(0, 10),
    normalize: (value) => trim(value),
    check: (value, ctx = {}) => {
      const v = trim(value);
      if (!v) return "";
      if (!isRealDate(v)) return "Enter a valid date.";
      if (ctx.today && v > addDays(ctx.today, 180)) return "Date of joining can be at most 180 days ahead.";
      if (ctx.today && v < addYears(ctx.today, -50)) return "Check the year: that's more than 50 years ago.";
      if (ctx.dob && isRealDate(ctx.dob) && v < addYears(ctx.dob, 18)) return "Date of joining is before the employee turned 18.";
      return "";
    },
  },

  pin: digitsRule({ length: 6, label: "PIN code", pattern: /^[1-9]\d{5}$/, patternMessage: "A PIN code can't start with 0." }),

  // Aadhaar: the last 4 digits, a masked number, or a full number (checked,
  // then only its last 4 are kept: see aadhaarLast4From on the server).
  aadhaar: {
    maxLength: 14,
    inputMode: "numeric",
    clean: (value) => str(value).replace(/[^0-9Xx*\s]/g, "").slice(0, 14),
    normalize: (value) => str(value).replace(/[\s-]/g, ""),
    check: (value) => {
      const v = str(value).replace(/[\s-]/g, "");
      if (!v) return "";
      if (/^\d{4}$/.test(v) || /^[Xx*]{8}\d{4}$/.test(v)) return "";
      if (/^\d{12}$/.test(v)) return /^[2-9]/.test(v) && verhoeffValid(v) ? "" : "This Aadhaar number isn't valid (check digit).";
      return "Enter the last 4 digits of the Aadhaar number.";
    },
  },

  pan: codeRule({
    maxLength: 10,
    label: "PAN",
    pattern: /^[A-Z]{5}\d{4}[A-Z]$/,
    message: "PAN is 5 letters, 4 digits and a letter, e.g. ABCPE1234F.",
    extra: (v) => (v[3] === "P" ? "" : "This PAN isn't an individual's (the 4th letter must be P)."),
  }),

  // Indian passport: a letter, then 7 digits.
  passport: codeRule({ maxLength: 8, label: "passport number", pattern: /^[A-Z][1-9]\d{6}$/, message: "Passport number is a letter and 7 digits, e.g. K1234567." }),

  // Voter ID (EPIC): 3 letters, then 7 digits.
  voterId: codeRule({ maxLength: 10, label: "voter ID", pattern: /^[A-Z]{3}\d{7}$/, message: "Voter ID is 3 letters and 7 digits, e.g. ABC1234567." }),

  // Driving licence: state code, 2-digit RTO, 4-digit year, 7 digits.
  drivingLicence: codeRule({
    maxLength: 15,
    label: "driving licence number",
    pattern: /^[A-Z]{2}\d{2}(19|20)\d{2}\d{7}$/,
    message: "Driving licence is 2 letters and 13 digits, e.g. MH0220110012345.",
  }),

  ifsc: codeRule({ maxLength: 11, label: "IFSC", pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/, message: "IFSC is 4 letters, a zero and 6 letters or digits, e.g. HDFC0001234." }),

  accountNumber: digitsRule({ minLength: 9, maxLength: 18, label: "Account number" }),
  micr: digitsRule({ length: 9, label: "MICR" }),
  uan: digitsRule({ length: 12, label: "UAN" }),
  esicIp: digitsRule({ length: 10, label: "ESIC IP number" }),

  // Year of passing: 1950 to next year.
  year: {
    maxLength: 4,
    inputMode: "numeric",
    clean: (value) => digitsOnly(value).slice(0, 4),
    normalize: (value) => (trim(value) === "" ? "" : Number(trim(value))),
    check: (value, ctx = {}) => {
      const v = trim(value);
      if (!v) return "";
      if (!/^\d{4}$/.test(v)) return "Enter a 4-digit year.";
      const max = ctx.today ? +ctx.today.slice(0, 4) + 1 : 2100;
      if (+v < 1950 || +v > max) return `Year must be between 1950 and ${max}.`;
      return "";
    },
  },

  // Score: a percentage (0 to 100) or a CGPA (0 to 10), up to 2 decimals.
  score: numberRule({ min: 0, max: 100, decimals: 2, label: "Score" }),

  // Annual CTC in rupees.
  ctc: numberRule({ min: 1000, max: 100000000, label: "CTC", unit: " ₹" }),

  probation: numberRule({ min: 0, max: 24, label: "Probation", unit: " months" }),
  notice: numberRule({ min: 0, max: 180, label: "Notice period", unit: " days" }),
};

// Rule names for messages that name the field ("Father's name is too short").
export const withLabel = (rule, label) => ({
  ...rule,
  check: (value, ctx) => rule.check(value, ctx).replace(/^(Name|This|Address|Designation|Number) /, `${label} `),
});

// Check one value; "" when fine.
export const checkField = (ruleName, value, ctx = {}) => {
  const rule = RULES[ruleName];
  if (!rule) throw new Error(`Unknown field rule: ${ruleName}`);
  return rule.check(value, ctx);
};

// Check one value and name the field in the message ("Legal name has
// characters it can't contain."); "" when fine.
export const checkAs = (ruleName, value, label, ctx = {}) => {
  const rule = RULES[ruleName];
  if (!rule) throw new Error(`Unknown field rule: ${ruleName}`);
  return withLabel(rule, label).check(value, ctx);
};
