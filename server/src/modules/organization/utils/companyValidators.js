// Company Profile identifier validators (spec §5).
//
// SHARED FILE: an identical copy lives at
//   client/src/modules/organization/utils/companyValidators.js
// server/test/companyValidators.test.js fails if the two copies differ.
// Edit one, then copy it over the other. No imports allowed here.
//
// Every validator takes the raw input and returns
//   { ok: true, value }            value is the normalised form to store
//   { ok: false, error }           error is a user-facing message
// Empty input is not an error here; "required" is checked by the caller.

export const PATTERNS = Object.freeze({
  PAN: /^[A-Z]{5}[0-9]{4}[A-Z]$/,
  TAN: /^[A-Z]{4}[0-9]{5}[A-Z]$/,
  GSTIN: /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
  CIN: /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/,
  LLPIN: /^[A-Z]{3}-[0-9]{4}$/,
  IFSC: /^[A-Z]{4}0[A-Z0-9]{6}$/,
  UDYAM: /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/,
  ESIC: /^[0-9]{17}$/,
  PIN: /^[1-9][0-9]{5}$/,
});

// GST state codes (first two digits of a GSTIN).
export const GST_STATE_CODES = Object.freeze({
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
  "99": "Centre Jurisdiction",
});

// Entity types whose registration number is a CIN.
export const CIN_ENTITY_TYPES = Object.freeze([
  "private_limited",
  "public_limited",
  "opc",
  "section8",
  "producer",
]);

// 4th character of the PAN by entity type (spec §5).
// Types not listed here (foreign, other) accept any valid PAN.
export const PAN_HOLDER_BY_ENTITY = Object.freeze({
  private_limited: "C",
  public_limited: "C",
  opc: "C",
  section8: "C",
  producer: "C",
  llp: "F",
  partnership: "F",
  trust: "T",
  society: "A",
  cooperative: "A",
  proprietorship: "P",
});

const PAN_HOLDER_NAMES = {
  C: "a company",
  F: "a firm or LLP",
  T: "a trust",
  A: "an AOP or society",
  P: "an individual or proprietor",
};

const ok = (value, extra = {}) => ({ ok: true, value, ...extra });
const fail = (error) => ({ ok: false, error });

// Upper-case and strip all whitespace. Used for every identifier.
export const normaliseId = (value) =>
  String(value ?? "").toUpperCase().replace(/\s+/g, "");

export const isBlank = (value) => normaliseId(value) === "";

const simple = (pattern, message) => (input) => {
  const value = normaliseId(input);
  if (!value) return ok("");
  return pattern.test(value) ? ok(value) : fail(message);
};

export const validatePan = (input, entityType) => {
  const value = normaliseId(input);
  if (!value) return ok("");

  if (!PATTERNS.PAN.test(value)) {
    return fail("PAN must be 5 letters, 4 digits and a letter, e.g. AAPCA1234F.");
  }

  const expected = PAN_HOLDER_BY_ENTITY[entityType];
  if (expected && value[3] !== expected) {
    return fail(
      `The 4th character of this PAN is "${value[3]}", but the PAN of ${PAN_HOLDER_NAMES[expected]} has "${expected}" there.`
    );
  }

  return ok(value);
};

export const validateTan = simple(
  PATTERNS.TAN,
  "TAN must be 4 letters, 5 digits and a letter, e.g. MUMA12345B."
);

export const validateCin = simple(
  PATTERNS.CIN,
  "CIN must be 21 characters, e.g. U72900MH2019PTC123456."
);

export const validateLlpin = simple(PATTERNS.LLPIN, "LLPIN must look like AAA-1234.");

export const validateIfsc = simple(
  PATTERNS.IFSC,
  "IFSC must be 4 letters, a zero and 6 letters or digits, e.g. HDFC0001234."
);

export const validateUdyam = simple(
  PATTERNS.UDYAM,
  "Udyam number must look like UDYAM-MH-12-1234567."
);

export const validateEsic = simple(PATTERNS.ESIC, "ESIC code must be exactly 17 digits.");

// --------------------------------------------------
// Statutory registration numbers (03 Tax & registrations)
// --------------------------------------------------
// Each format: { pattern, hint, placeholder }. hint/placeholder are shown
// in the UI for the selected type.

export const REGISTRATION_FORMATS = Object.freeze({
  pf: {
    pattern: /^[A-Z]{2}[A-Z]{3}\d{7}\d{3}$/,
    hint: "Region (2 letters), office (3 letters), establishment (7 digits), extension (3 digits). Slashes and spaces are removed.",
    placeholder: "MHBAN0012345000",
  },
  esic: { pattern: /^\d{17}$/, hint: "17 digits.", placeholder: "31000123450001001" },
  lin: { pattern: /^\d{10}$/, hint: "10 digits.", placeholder: "1234567890" },
  fcrn: { pattern: /^F\d{5}$/, hint: "F followed by 5 digits.", placeholder: "F01234" },
  pt_maharashtra: { pattern: /^27\d{9}P$/, hint: "27, then 9 digits, then P (Maharashtra).", placeholder: "27123456789P" },
  general: {
    pattern: /^[A-Z0-9/.-]{3,30}$/,
    hint: "3 to 30 characters: letters, digits, / . and -.",
    placeholder: "",
  },
});

const formatFail = (format, label) => fail(`${label} must match: ${format.hint}`);

// Uppercase, spaces removed; for PF also slashes and hyphens
// (MH/BAN/0012345/000 -> MHBAN0012345000).
const compactPf = (input) => String(input ?? "").toUpperCase().replace(/[\s/-]+/g, "");

export const validatePfNumber = (input, { subcode = false } = {}) => {
  const value = compactPf(input);
  if (!value) return ok("");
  const label = subcode ? "PF sub-code" : "PF establishment code";
  if (!REGISTRATION_FORMATS.pf.pattern.test(value)) return formatFail(REGISTRATION_FORMATS.pf, label);
  if (subcode && value.endsWith("000")) return fail("A PF sub-code's extension (last 3 digits) can't be 000.");
  return ok(value);
};

const byFormat = (key, label) => (input) => {
  const value = normaliseId(input);
  if (!value) return ok("");
  return REGISTRATION_FORMATS[key].pattern.test(value) ? ok(value) : formatFail(REGISTRATION_FORMATS[key], label);
};

export const validateLin = byFormat("lin", "LIN");
export const validateFcrn = byFormat("fcrn", "FCRN");
export const validatePtMaharashtra = byFormat("pt_maharashtra", "Maharashtra PT number");
// Any other registration or licence number.
export const validateGeneralRegistration = byFormat("general", "Registration number");

export const isMaharashtra = (state) => /^(maharashtra|mh)$/i.test(String(state ?? "").trim());

// Format key for a registration type (and state, for PT).
export const registrationFormatKey = (type, { state } = {}) => {
  if (type === "pf_establishment" || type === "pf_subcode") return "pf";
  if (type === "esic_employer" || type === "esic_subcode") return "esic";
  if ((type === "pt_ptrc" || type === "pt_ptec") && isMaharashtra(state)) return "pt_maharashtra";
  if (type === "gstin") return "gstin";
  return "general";
};

// { hint, placeholder } for the UI.
export const registrationFormatOf = (type, { state } = {}) => {
  const key = registrationFormatKey(type, { state });
  if (key === "gstin") return { key, hint: "15 characters, e.g. 27AAPCA1234F1ZV.", placeholder: "27AAPCA1234F1ZV" };
  const { hint, placeholder } = REGISTRATION_FORMATS[key];
  if (type === "pf_subcode") {
    return { key, hint: `${hint} The extension can't be 000.`, placeholder: "MHBAN0012345001" };
  }
  return { key, hint, placeholder };
};

// Validate a statutory registration number for its type.
// options.state: the row's state (PT format); options.pan: company PAN (GSTIN).
export const validateStatutoryRegistration = (type, input, { state, pan } = {}) => {
  switch (registrationFormatKey(type, { state })) {
    case "gstin":
      return validateGstin(input, { pan });
    case "pf":
      return validatePfNumber(input, { subcode: type === "pf_subcode" });
    case "esic":
      return validateEsic(input);
    case "pt_maharashtra":
      return validatePtMaharashtra(input);
    default:
      return validateGeneralRegistration(input);
  }
};

export const validatePin = (input) => {
  const value = String(input ?? "").replace(/\s+/g, "");
  if (!value) return ok("");
  return PATTERNS.PIN.test(value)
    ? ok(value)
    : fail("PIN code must be 6 digits and cannot start with 0.");
};

const GST_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// Check character for the first 14 characters of a GSTIN (mod-36 scheme).
export const gstinCheckChar = (first14) => {
  let sum = 0;

  for (let i = 0; i < 14; i += 1) {
    const code = GST_CHARSET.indexOf(first14[i]);
    const product = code * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }

  return GST_CHARSET[(36 - (sum % 36)) % 36];
};

// options.pan: the company PAN; when set, GSTIN characters 3-12 must equal it.
export const validateGstin = (input, { pan } = {}) => {
  const value = normaliseId(input);
  if (!value) return ok("");

  if (!PATTERNS.GSTIN.test(value)) {
    return fail("GSTIN must be 15 characters, e.g. 27AAPCA1234F1ZV.");
  }

  const stateCode = value.slice(0, 2);
  const stateName = GST_STATE_CODES[stateCode];
  if (!stateName) {
    return fail(`GSTIN starts with "${stateCode}", which is not a GST state code.`);
  }

  if (gstinCheckChar(value.slice(0, 14)) !== value[14]) {
    return fail("This GSTIN's last character doesn't match its check digit. Check for a typo.");
  }

  const companyPan = normaliseId(pan);
  if (companyPan && value.slice(2, 12) !== companyPan) {
    return fail(`Characters 3-12 of the GSTIN (${value.slice(2, 12)}) must match the company PAN (${companyPan}).`);
  }

  return ok(value, { stateCode, stateName });
};

export const registrationNumberLabel = (entityType) => {
  if (CIN_ENTITY_TYPES.includes(entityType)) return "CIN";
  if (entityType === "llp") return "LLPIN";
  if (entityType === "partnership") return "Firm Reg. No.";
  if (["trust", "society", "cooperative"].includes(entityType)) return "Reg. No.";
  return "Registration No.";
};

// Registration number in Basic info: CIN or LLPIN where the entity type has
// one, free text (up to 60 characters) otherwise.
export const validateRegistrationNumber = (input, entityType) => {
  if (CIN_ENTITY_TYPES.includes(entityType)) return validateCin(input);
  if (entityType === "llp") return validateLlpin(input);

  const value = String(input ?? "").trim().toUpperCase();
  if (!value) return ok("");
  if (value.length > 60) return fail("Registration number must not exceed 60 characters.");
  return ok(value);
};

// --------------------------------------------------
// Registration proof by entity type (01 Basic info)
// --------------------------------------------------
// The rules are data: ENTITY_PROOF in server companyProfileConstants.js and
// client companyOptions.js. These helpers take that config as an argument
// so this file stays import-free.

// number.format in ENTITY_PROOF -> validator.
//   registration: any other registration / licence number (firm, trust,
//   society, Shops & Establishment, other); see REGISTRATION_FORMATS.general.
export const PROOF_NUMBER_FORMATS = Object.freeze({
  cin: validateCin,
  llpin: validateLlpin,
  udyam: validateUdyam,
  gstin: (input) => validateGstin(input),
  fcrn: (input) => validateFcrn(input),
  registration: (input) => validateGeneralRegistration(input),
});

// The rule for one entity type, with the picked option applied:
//   { proof, number, supporting, options, option }
// proof / number are null while an entity type with options (proprietorship)
// has none picked. Returns null for an unknown or empty entity type.
export const resolveEntityProof = (config, entityType, option) => {
  const rule = config[entityType];
  if (!rule) return null;
  if (!rule.options) return { ...rule, options: null, option: "" };
  const picked = rule.options.find((item) => item.value === option);
  return {
    ...rule,
    proof: picked ? picked.proof : null,
    number: picked ? picked.number : null,
    option: picked ? picked.value : "",
  };
};

// Format check of the registration number against a resolved rule's number.
// Empty is fine here (callers check `required`).
export const validateProofNumber = (input, numberRule) => {
  if (!numberRule) {
    return String(input ?? "").trim() ? fail("Choose the registration proof first.") : ok("");
  }
  const check = PROOF_NUMBER_FORMATS[numberRule.format] || PROOF_NUMBER_FORMATS.registration;
  const result = check(input);
  if (result.ok || !["registration", "fcrn"].includes(numberRule.format)) return result;
  // Name the field ("Trust registration no. must match: ...").
  return fail(result.error.replace(/^(Registration number|FCRN)/, numberRule.label));
};

// --------------------------------------------------
// Contact details (07 Contact info, 06 Signatories, 05 Portals)
// --------------------------------------------------

export const validateEmail = (input) => {
  const value = String(input ?? "").trim().toLowerCase();
  if (!value) return ok("");
  if (value.length > 160) return fail("Email must not exceed 160 characters.");
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? ok(value) : fail("Enter a valid email address.");
};

// Indian mobile: 10 digits starting 6-9, optional +91 / 91 / 0 prefix.
// Returned as the 10 digits.
export const validateMobile = (input) => {
  const value = String(input ?? "").replace(/[\s()-]/g, "");
  if (!value) return ok("");
  const match = value.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return match ? ok(match[1]) : fail("Enter a 10-digit mobile number starting with 6, 7, 8 or 9.");
};

// Landline, mobile or fax: digits with an optional leading +, 8 to 15 digits.
export const validatePhone = (input) => {
  const raw = String(input ?? "").trim();
  if (!raw) return ok("");
  const value = raw.replace(/[\s()-]/g, "");
  return /^\+?\d{8,15}$/.test(value) ? ok(raw.replace(/\s+/g, " ")) : fail("Enter a valid phone number (8 to 15 digits).");
};

// Website: http(s) URL; "example.com" becomes "https://example.com".
export const validateWebsite = (input) => {
  const raw = String(input ?? "").trim();
  if (!raw) return ok("");
  const value = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  if (value.length > 200) return fail("Website must not exceed 200 characters.");
  return /^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i.test(value)
    ? ok(value)
    : fail("Enter a website such as https://example.com.");
};

// Signatory PAN. Directors, managing directors, company secretaries and
// proprietors are individuals, so the 4th character must be "P".
const INDIVIDUAL_DESIGNATIONS = ["director", "managing_director", "company_secretary", "proprietor"];

export const validateSignatoryPan = (input, designation) =>
  validatePan(input, INDIVIDUAL_DESIGNATIONS.includes(designation) ? "proprietorship" : undefined);
