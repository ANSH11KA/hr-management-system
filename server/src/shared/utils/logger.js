// The server's one logger. JSON lines (one object per line) by default, or
// a readable line with LOG_FORMAT=pretty; the level comes from LOG_LEVEL
// (error, warn, info, debug, or silent; default info).
//
// Every value passes through redact() first. Never logged in clear:
// passwords, tokens (JWT, invite and reset tokens, Bearer headers), salary
// amounts, Aadhaar numbers, PAN, bank account numbers, DSC secrets, and
// database connection strings. test/logger.test.js holds the list.
//
// Scripts (src/scripts, the seed, config/runScript.js) keep printing plain
// text with console: their output is for the person running them.

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

export const REDACTED = "[REDACTED]";

// Keys whose values are never logged (compared without case, "_" or "-").
export const SENSITIVE_KEYS = Object.freeze([
  // Passwords and secrets
  "password",
  "newpassword",
  "currentpassword",
  "confirmpassword",
  "passwordhash",
  "secret",
  "jwtsecret",
  "apikey",
  "otp",
  "pin",
  "ekycpin",
  "tokenpassword",
  "downloadkey",
  "dscpassword",
  "encryptionkey",
  // Tokens and credentials
  "token",
  "accesstoken",
  "refreshtoken",
  "invitetoken",
  "resettoken",
  "resetcode",
  "resetcodehash",
  "codehash",
  "authorization",
  "cookie",
  "setcookie",
  "jwt",
  "mongouri",
  "uri",
  "connectionstring",
  // Education, certifications, emergency contacts, previous employment
  // and references (the employee's and other people's personal data)
  "background",
  "backgrounddata",
  "education",
  "certifications",
  "educationnotapplicable",
  "emergencycontact",
  "emergencycontacts",
  "employmenthistory",
  "previousemployment",
  "references",
  "rollnumber",
  "marks",
  // Identity numbers
  "aadhaar",
  "aadhaarnumber",
  "aadhar",
  "pan",
  "pannumber",
  // Bank
  "accountnumber",
  "bankaccount",
  "bankaccountnumber",
  "accountnumberencrypted",
  // Salary amounts
  "salary",
  "annualctc",
  "ctc",
  "monthlyctc",
  "gross",
  "net",
  "basic",
  "amount",
  "earnings",
  "deductions",
  "employer",
  "tds",
  "pay",
  "netpay",
  "grosspay",
]);

const SENSITIVE = new Set(SENSITIVE_KEYS);
const keyIsSensitive = (key) => SENSITIVE.has(String(key).toLowerCase().replace(/[_-]/g, ""));

// Patterns masked inside any logged text.
const PATTERNS = [
  [/\b(password|passwd|pwd|secret|token|pin)(\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, `$1$2${REDACTED}`], // key=value in text
  // A reset code in text: exactly 6 digits after "resetCode", "reset code"
  // or "otp" (: or =), or after "code is". Other numbers stay readable,
  // e.g. "code: 11000" (MongoDB duplicate key) or "E11000".
  [/\b(reset[ _-]?code|otp)(\s*[:=]\s*)("?)\d{6}\b\3/gi, `$1$2${REDACTED}`],
  [/\b(code is\s+)\d{6}\b/gi, `$1${REDACTED}`],
  [/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, REDACTED], // JWT
  [/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, `$1 ${REDACTED}`],
  [/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, `$1${REDACTED}@`], // credentials in a connection string
  [/\b[A-Z]{5}\d{4}[A-Z]\b/g, REDACTED], // PAN
  [/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, REDACTED], // Aadhaar (12 digits)
  [/\b\d{9,18}\b/g, REDACTED], // bank account numbers and other long numbers
  [/\b[a-f0-9]{40,}\b/gi, REDACTED], // invite / reset tokens (hex)
];

export const redactText = (text) => PATTERNS.reduce((out, [rx, to]) => out.replace(rx, to), String(text));

// A copy of `value` with sensitive keys and patterns masked. Errors become
// { name, message, stack, statusCode }. Depth-limited and cycle-safe.
export const redact = (value, depth = 0, seen = new WeakSet()) => {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return String(value);
  if (typeof value === "function") return undefined;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return redact({ name: value.name, message: value.message, ...(value.statusCode ? { statusCode: value.statusCode } : {}), ...(value.code ? { code: value.code } : {}), stack: value.stack }, depth, seen);
  }
  if (typeof value === "object") {
    if (seen.has(value)) return "[Circular]";
    if (depth >= 6) return "[Object]";
    seen.add(value);
    if (typeof value.toHexString === "function") return value.toHexString(); // ObjectId
    if (Array.isArray(value)) return value.slice(0, 50).map((item) => redact(item, depth + 1, seen));
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = keyIsSensitive(key) ? REDACTED : redact(item, depth + 1, seen);
    return out;
  }
  return redactText(String(value));
};

const levelOf = (env = process.env) => {
  const wanted = String(env.LOG_LEVEL || "info").toLowerCase();
  if (wanted === "silent") return -1;
  return wanted in LEVELS ? LEVELS[wanted] : LEVELS.info;
};

const pretty = (entry) => {
  const { time, level, msg, ...rest } = entry;
  const extra = Object.entries(rest)
    .filter(([key]) => key !== "stack")
    .map(([key, v]) => `${key}=${typeof v === "object" ? JSON.stringify(v) : v}`)
    .join(" ");
  return `${time.slice(11, 19)} ${level.toUpperCase().padEnd(5)} ${msg}${extra ? ` ${extra}` : ""}${rest.stack ? `\n${rest.stack}` : ""}`;
};

// createLogger({ env, write }) for tests; `logger` below for the server.
export const createLogger = ({ env = process.env, write, bindings = {} } = {}) => {
  const out =
    write ||
    ((level, line) => {
      if (level === "error" || level === "warn") process.stderr.write(`${line}\n`);
      else process.stdout.write(`${line}\n`);
    });
  const max = levelOf(env);
  const format = String(env.LOG_FORMAT || "json").toLowerCase();

  const log = (level, msg, fields = {}) => {
    if (LEVELS[level] > max) return;
    const data = fields instanceof Error ? { error: fields } : fields;
    const entry = { time: new Date().toISOString(), level, msg: redactText(msg), ...redact({ ...bindings, ...data }) };
    // An error's stack goes to the top level so log tools show it.
    if (entry.error?.stack) {
      entry.stack = entry.error.stack;
      delete entry.error.stack;
    }
    out(level, format === "pretty" ? pretty(entry) : JSON.stringify(entry));
  };

  return {
    error: (msg, fields) => log("error", msg, fields),
    warn: (msg, fields) => log("warn", msg, fields),
    info: (msg, fields) => log("info", msg, fields),
    debug: (msg, fields) => log("debug", msg, fields),
    child: (more) => createLogger({ env, write, bindings: { ...bindings, ...more } }),
    level: () => Object.keys(LEVELS).find((key) => LEVELS[key] === max) || "silent",
  };
};

export const logger = createLogger();
