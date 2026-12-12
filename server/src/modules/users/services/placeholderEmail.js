// Does an account's email look like a placeholder rather than a real,
// working mailbox? Pure; used by scripts/listPlaceholderEmails.js before
// Forgot password goes live (a reset code goes only to the account's own
// email). "" when it looks real, else the reason.

// Reserved or demo domains (RFC 2606/6761 and the seed's demo.com).
const PLACEHOLDER_DOMAINS = ["demo.com", "example.com", "example.org", "example.net", "test.com", "company.com", "domain.com", "email.com", "mailinator.com"];
const PLACEHOLDER_TLDS = ["test", "example", "invalid", "localhost", "local"];
const PLACEHOLDER_LOCALS = /^(no-?reply|noemail|none|null|test\d*|dummy\d*|demo\d*|fake\d*|placeholder|na|n\/a|xxx+)$/;

export const placeholderReason = (email) => {
  const value = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!value) return "no email";
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return "not an email address";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) && !PLACEHOLDER_TLDS.includes(domain)) return "domain without a dot or with odd characters";
  if (PLACEHOLDER_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return `placeholder domain (${domain})`;
  const tld = domain.split(".").pop();
  if (PLACEHOLDER_TLDS.includes(tld)) return `reserved domain ending (.${tld})`;
  if (PLACEHOLDER_LOCALS.test(local)) return `placeholder name before the @ (${local})`;
  return "";
};

// The command that gives one listed account a real email (printed by
// scripts/listPlaceholderEmails.js; never run from there).
export const setEmailCommand = (email) => `npm run prod -- src/scripts/setUserEmail.js ${email} <real-email> --dry-run`;
