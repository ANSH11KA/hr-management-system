// Set-password invites (Create employee). HR never types a password: the
// new account gets a random, unknown password hash and a single-use link.
//
// The token is 32 random bytes (base64url) shown to HR once; only its
// SHA-256 hash is stored, so a database leak can't be used to log in.
// A new invite replaces the previous one; using it clears it.
import crypto from "node:crypto";

import bcrypt from "bcryptjs";

export const INVITE_HOURS = 72;

const httpError = (status, message) => Object.assign(new Error(message), { statusCode: status });

export const hashInviteToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

// { token, tokenHash, expiresAt }
export const createInvite = (now = new Date(), hours = INVITE_HOURS) => {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, tokenHash: hashInviteToken(token), expiresAt: new Date(now.getTime() + hours * 3600 * 1000) };
};

// A password hash nobody knows: the account can't be logged into until the
// invite is used.
export const unusablePasswordHash = () => bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);

export const isInviteToken = (token) => typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);

// For a user found by token hash: throws 410 when it can't be used.
export const assertInviteUsable = (user, now = new Date()) => {
  if (!user || !user.mustSetPassword) throw httpError(404, "This link is not valid. Ask HR for a new one.");
  if (user.isActive === false) throw httpError(403, "Account deactivated. Please contact HR.");
  if (!user.inviteExpiresAt || user.inviteExpiresAt.getTime() <= now.getTime()) {
    throw httpError(410, "This link has expired. Ask HR for a new one.");
  }
};

// "" when acceptable, else the reason.
export const newPasswordError = (password, { email = "", name = "" } = {}) => {
  if (typeof password !== "string") return "Enter a password.";
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use letters and at least one number.";
  const lower = password.toLowerCase();
  const local = String(email).split("@")[0].toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return "Don't use your email address in the password.";
  const first = String(name).split(/\s+/)[0]?.toLowerCase() || "";
  if (first.length >= 4 && lower.includes(first)) return "Don't use your name in the password.";
  return "";
};

// Public view of an invite for the set-password page.
export const invitePreview = (user) => ({
  name: user.name,
  email: user.email,
  expiresAt: user.inviteExpiresAt,
});
