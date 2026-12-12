// Forgot password (a 6-digit code by email) and Change my password.
// docs/PASSWORD_RESET.md has the rules. Both act only on the caller's own
// account: the reset on the account the email belongs to (proved by the
// code), the change on req.user. No permission is needed.
//
// Stored: an HMAC-SHA256 of the code (keyed with JWT_SECRET and the user
// id), its expiry and the wrong tries. Never the code itself; nothing here
// logs or returns a code or a password.
import crypto from "node:crypto";

import bcrypt from "bcryptjs";

import User from "../../users/models/User.js";
import AccountAudit from "../models/AccountAudit.js";
import { newPasswordError } from "../../users/services/inviteService.js";
import { accountChannel, passwordChangedMessage, RESET_CODE_MINUTES, resetCodeMessage } from "./accountChannel.js";
import { logger } from "../../../shared/utils/logger.js";

export const MAX_CODE_TRIES = 5;
export const CODE_PATTERN = /^\d{6}$/;

// The same answer whether or not the account exists or is active.
export const RESET_REQUESTED =
  "If that email belongs to an active account, a 6-digit code is on its way to it. It works for 10 minutes.";
// One answer for every failed code check (unknown email, wrong, expired,
// used, too many tries), so it says nothing about the account.
export const RESET_CODE_FAILED =
  "That code isn't right, or it has expired. After 5 wrong tries a code stops working: then ask for a new one.";

// fields: per-field messages (middleware/error.js sends them as `fields`).
const httpError = (status, message, fields) => Object.assign(new Error(message), { statusCode: status, ...(fields ? { fields } : {}) });

export const normaliseEmail = (email) => (typeof email === "string" ? email.trim().toLowerCase() : "");

export const makeCode = (random = crypto.randomInt) => String(random(0, 1000000)).padStart(6, "0");

export const hashCode = (userId, code, secret = process.env.JWT_SECRET) => {
  if (!secret) throw new Error("JWT_SECRET is not configured.");
  return crypto.createHmac("sha256", secret).update(`${userId}:${code}`).digest("hex");
};

const sameHash = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
};

// Database access and the clock (tests replace these).
const SELECT = "+passwordHash +resetCodeHash +resetExpiresAt +resetAttempts name email isActive";
export const passwordDeps = {
  now: () => new Date(),
  findByEmail: (email) => User.findOne({ email }).select(SELECT).lean(),
  findById: (id) => User.findById(id).select(SELECT).lean(),
  // Conditional update: null when the filter no longer matches.
  update: (filter, update) => User.findOneAndUpdate(filter, update, { new: true }).select("_id").lean(),
  audit: (entry) => AccountAudit.create(entry),
  hashPassword: (password) => bcrypt.hash(password, 10),
  checkPassword: (password, hash) => (hash ? bcrypt.compare(password, hash) : Promise.resolve(false)),
};

// Sent after the answer, so a slow mail server doesn't show in the timing.
const deliver = (user, message) =>
  Promise.resolve()
    .then(() => accountChannel.current.send({ user, ...message }))
    .catch((error) => logger.error("Account message failed", { error, channel: accountChannel.current.name }));

const audit = (user, action) =>
  Promise.resolve(passwordDeps.audit({ user: user._id, userEmail: user.email || "", action, channel: accountChannel.current.name, performedAt: passwordDeps.now() })).catch((error) =>
    logger.error("Password audit failed", { error, action })
  );

// What every successful password change also clears.
const CLEARED = { resetCodeHash: 1, resetExpiresAt: 1, inviteTokenHash: 1, inviteExpiresAt: 1 };

// An id no account has: the update for an unknown email matches nothing.
const NO_ACCOUNT = "000000000000000000000000";

// ---- Forgot password: ask for a code ----
// Returns the message; sends a code only to an active account's own email.
// Same work either way, so the time taken says nothing about the account:
// one lookup, one code made and hashed, one conditional update (matching
// nothing when there's no active account). The email and the audit entry
// go out after the answer, never awaited.
export const requestResetCode = async ({ email }) => {
  const address = normaliseEmail(email);
  if (!address) throw httpError(400, "Enter your email address.", { email: "Enter your email address." });
  const user = await passwordDeps.findByEmail(address);
  const active = Boolean(user && user.isActive !== false && user.email);
  const code = makeCode();
  const id = active ? user._id : NO_ACCOUNT;
  // Replaces any earlier code: that one stops working.
  await passwordDeps.update(
    { _id: id, isActive: { $ne: false } },
    { $set: { resetCodeHash: hashCode(id, code), resetExpiresAt: new Date(passwordDeps.now().getTime() + RESET_CODE_MINUTES * 60000), resetAttempts: 0 } }
  );
  if (active) {
    deliver(user, resetCodeMessage(code));
    audit(user, "reset_code_sent");
  }
  return { message: RESET_REQUESTED };
};

// ---- Forgot password: the code and a new password ----
export const resetWithCode = async ({ email, resetCode, password }) => {
  const address = normaliseEmail(email);
  const code = typeof resetCode === "string" ? resetCode.trim() : "";
  if (!address || !CODE_PATTERN.test(code)) throw httpError(400, RESET_CODE_FAILED);

  const user = await passwordDeps.findByEmail(address);
  const now = passwordDeps.now();
  const live =
    user &&
    user.isActive !== false &&
    user.resetCodeHash &&
    user.resetExpiresAt &&
    new Date(user.resetExpiresAt).getTime() > now.getTime() &&
    (user.resetAttempts || 0) < MAX_CODE_TRIES;
  if (!live) throw httpError(400, RESET_CODE_FAILED);

  if (!sameHash(hashCode(user._id, code), user.resetCodeHash)) {
    // One more wrong try on this code; the fifth ends it.
    await passwordDeps.update({ _id: user._id, resetCodeHash: user.resetCodeHash }, { $inc: { resetAttempts: 1 } });
    throw httpError(400, RESET_CODE_FAILED);
  }

  // The code is right: now the password (a bad one doesn't use up a try).
  const problem = await passwordProblem(password, user);
  if (problem) throw httpError(400, problem, { password: problem });

  // Single use: only while this exact code is still live.
  const changed = await passwordDeps.update(
    { _id: user._id, resetCodeHash: user.resetCodeHash, resetExpiresAt: { $gt: now }, resetAttempts: { $lt: MAX_CODE_TRIES } },
    { $set: { passwordHash: await passwordDeps.hashPassword(password), mustSetPassword: false, passwordChangedAt: now, resetAttempts: 0 }, $unset: CLEARED }
  );
  if (!changed) throw httpError(400, RESET_CODE_FAILED);

  audit(user, "reset_by_code");
  deliver(user, passwordChangedMessage({ how: "reset", at: now }));
  return { message: "Your password is changed. Sign in with the new one.", userId: user._id };
};

// The invite rules (inviteService.newPasswordError), and not the current one.
const passwordProblem = async (password, user) => {
  const rule = newPasswordError(password, user);
  if (rule) return rule;
  if (await passwordDeps.checkPassword(password, user.passwordHash)) return "Choose a password different from your current one.";
  return "";
};

// ---- Change my password (signed in) ----
// Only req.user's account; nothing in the body picks another one.
export const changeOwnPassword = async ({ userId, currentPassword, newPassword, confirmPassword }) => {
  const user = await passwordDeps.findById(userId);
  if (!user || user.isActive === false) throw httpError(401, "Account inactive or not found.");
  if (typeof currentPassword !== "string" || !currentPassword) {
    throw httpError(400, "Enter your current password.", { currentPassword: "Enter your current password." });
  }
  if (!(await passwordDeps.checkPassword(currentPassword, user.passwordHash))) {
    throw httpError(400, "Your current password isn't right.", { currentPassword: "Your current password isn't right." });
  }
  const problem = await passwordProblem(newPassword, user);
  if (problem) throw httpError(400, problem, { newPassword: problem });
  if (confirmPassword !== undefined && confirmPassword !== newPassword) {
    throw httpError(400, "The new passwords don't match.", { confirmPassword: "The new passwords don't match." });
  }

  const now = passwordDeps.now();
  // Tokens issued before now stop working (middleware/auth.js); the caller
  // gets a new one.
  await passwordDeps.update(
    { _id: user._id },
    { $set: { passwordHash: await passwordDeps.hashPassword(newPassword), mustSetPassword: false, passwordChangedAt: now, resetAttempts: 0 }, $unset: CLEARED }
  );
  audit(user, "password_changed");
  deliver(user, passwordChangedMessage({ how: "changed", at: now }));
  return { message: "Password changed. Your other devices are signed out.", userId: user._id, changedAt: now };
};
