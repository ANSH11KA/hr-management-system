// The server's rule (users/services/inviteService.newPasswordError); the
// server checks again, and also refuses the current password.
export const PASSWORD_HINT = "At least 8 characters, with letters and a number. Not your email or name.";

export const passwordProblem = (password, { email = "", name = "" } = {}) => {
  if (!password) return "Enter a new password.";
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use letters and at least one number.";
  const lower = password.toLowerCase();
  const local = String(email).split("@")[0].toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return "Don't use your email address in the password.";
  const first = String(name).trim().split(/\s+/)[0]?.toLowerCase() || "";
  if (first.length >= 4 && lower.includes(first)) return "Don't use your name in the password.";
  return "";
};

// Per-field messages from the server (middleware/error.js `fields`).
export const fieldsOf = (error) => error?.response?.data?.fields || {};
