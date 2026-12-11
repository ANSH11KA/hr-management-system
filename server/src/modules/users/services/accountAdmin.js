// Account changes made from a script by the person running production:
//   scripts/setUserEmail.js   change one account's sign-in email
//   scripts/createFirstHr.js  the first HR account of a fresh installation
//   scripts/setUserActive.js  deactivate or reactivate one account
// docs/DAY7_PLAN.md, "Handover to the company". The plans are pure (tested
// in test/accountAdmin.test.js); the database work is behind accountDeps.
// Nothing here sets, prints, logs or stores a password or a code.
import os from "node:os";

import User from "../models/User.js";
import Role from "../models/Role.js";
import Permission from "../models/Permission.js";
import Employee from "../../employees/models/Employee.js";
import AccountAudit from "../../auth/models/AccountAudit.js";
import { unusablePasswordHash } from "./inviteService.js";
import { assertCanDeactivateUser } from "./userAccessService.js";
import { placeholderReason } from "./placeholderEmail.js";
import { normaliseEmail } from "../../auth/services/passwordService.js";
import { maskEmail, smtpTransport, transportChoice } from "../../notifications/services/emailTransport.js";
import { appOrigin } from "../../notifications/services/emailChannel.js";

export { normaliseEmail };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// What an HR account must be able to do from day one.
export const HR_ESSENTIAL_PERMISSIONS = Object.freeze(["user.access.manage", "role.manage", "employee.create"]);

export const scriptAccount = () => {
  try {
    return os.userInfo().username || "";
  } catch {
    return process.env.USERNAME || process.env.USER || "";
  }
};

const day = (date) => (date ? new Date(date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

// ---------------- Change the sign-in email ----------------

// What a change would do. Pure.
//   user     { _id, name, email, role, isActive, mustSetPassword, inviteExpiresAt }
//   profile  the linked Employee ({ employeeId, contact.personalEmail }) or null
//   takenBy  another user already holding newEmail, or null
//   mail     transportChoice() result: { kind: "smtp" | "log", reason }
// -> { error } or { oldEmail, newEmail, profileUpdate, notice, lines }
export const planEmailChange = ({ user, profile = null, newEmail, takenBy = null, mail = { kind: "log", reason: "" }, now = new Date() }) => {
  if (!user) return { error: "No account with that email. Nothing was changed." };
  const oldEmail = normaliseEmail(user.email);
  const next = normaliseEmail(newEmail);
  if (!EMAIL.test(next) || next.length > 254) return { error: `"${newEmail}" isn't an email address. Nothing was changed.` };
  if (next === oldEmail) return { error: "The new email is the same as the current one. Nothing was changed." };
  if (takenBy && String(takenBy._id) !== String(user._id)) return { error: `${next} is already the sign-in email of another account. Nothing was changed.` };
  const placeholder = placeholderReason(next);
  if (placeholder) return { error: `${next} looks like a placeholder (${placeholder}). Use the person's real, working email. Nothing was changed.` };

  const personal = normaliseEmail(profile?.contact?.personalEmail || "");
  const profileUpdate = Boolean(profile && personal && personal === oldEmail);
  const inviteOpen = Boolean(user.mustSetPassword && user.inviteExpiresAt && new Date(user.inviteExpiresAt).getTime() > now.getTime());
  const oldPlaceholder = placeholderReason(oldEmail);
  const notice = oldPlaceholder
    ? { send: false, why: `not sent: the old address looks like a placeholder (${oldPlaceholder})` }
    : mail.kind === "smtp"
      ? { send: true, why: `sent to the old address (${maskEmail(oldEmail)})` }
      : { send: false, why: `not sent: email isn't set up where this script runs${mail.reason ? ` (${mail.reason})` : " (EMAIL_TRANSPORT is log)"}` };

  const lines = [
    `Account:          ${user.name || "(no name)"} · account type ${user.role || "?"} · ${user.isActive === false ? "deactivated" : "active"}`,
    `Sign-in email:    ${oldEmail}  ->  ${next}`,
    profile
      ? `Employee profile: ${profile.employeeId || "(no id)"}; personal email ${personal ? `${personal}: ${profileUpdate ? "changes too (it equals the old sign-in email)" : "stays as it is (it isn't the old sign-in email)"}` : "not set: nothing to change"}`
      : "Employee profile: none (this account has no employee profile)",
    "Sessions:         every current session of this account ends; it signs in again with the new email",
    user.mustSetPassword
      ? inviteOpen
        ? `Invite link:      an unused link (valid until ${day(user.inviteExpiresAt)} IST) is cancelled; HR makes a new one ("New invite link" on the Employees page), so it reaches the new address`
        : "Invite link:      the password was never set and the link has expired; HR makes a new one after the change"
      : "Invite link:      none (the password is already set)",
    "Reset code:       any unused Forgot password code is cancelled",
    "Password:         not touched; nothing about it is shown or stored",
    `Notice email:     ${notice.why}`,
  ];
  return { oldEmail, newEmail: next, profileUpdate, notice, lines };
};

export const emailChangedMessage = ({ oldEmail, newEmail, origin = appOrigin() }) => ({
  subject: "The sign-in email of your HRMS account was changed",
  text:
    `The sign-in email of your HRMS account was changed from ${oldEmail} to ${maskEmail(newEmail)}. ` +
    "From now on you sign in with the new address, and every device that was signed in has been signed out.\n\n" +
    `If you didn't expect this, contact HR. (${origin}/login)`,
});

// Database work and the notice (tests replace these).
export const accountDeps = {
  now: () => new Date(),
  findUserByEmail: (email) => User.findOne({ email }).select("name email role roles isActive mustSetPassword inviteExpiresAt").lean(),
  findProfile: (userId) => Employee.findOne({ user: userId }).select("employeeId employmentStatus contact.personalEmail").lean(),
  // Refuses (409) when the user is the last active holder of role.manage.
  assertCanDeactivate: (userId) => assertCanDeactivateUser(userId),
  updateUser: (filter, update) => User.findOneAndUpdate(filter, update, { returnDocument: "after" }).select("_id email").lean(),
  updateProfile: (filter, update) => Employee.updateOne(filter, update),
  audit: (entry) => AccountAudit.create(entry),
  mailChoice: () => transportChoice(process.env),
  sendMail: (message) => smtpTransport(process.env).send(message),
  // First HR
  hrRole: () => Role.findOne({ code: "hr" }).select("code isActive permissions").lean(),
  permissionIds: (codes) => Permission.find({ code: { $in: codes } }).select("code").lean(),
  permissionCount: () => Permission.countDocuments({}),
  activeHrAccounts: (hrRoleId) =>
    User.find({ isActive: { $ne: false }, $or: [{ role: "hr" }, ...(hrRoleId ? [{ roles: hrRoleId }] : [])] }).select("email").lean(),
  employeeIdTaken: (employeeId) => Employee.exists({ employeeId }),
  createUser: async (fields) => User.create({ ...fields, passwordHash: await unusablePasswordHash() }),
  createProfile: (fields) => Employee.create(fields),
  removeUser: (id) => User.deleteOne({ _id: id }),
};

// Loads what planEmailChange needs.
export const loadEmailChange = async ({ currentEmail, newEmail }) => {
  const user = await accountDeps.findUserByEmail(normaliseEmail(currentEmail));
  if (!user) return planEmailChange({ user: null, newEmail });
  const [profile, takenBy] = await Promise.all([accountDeps.findProfile(user._id), accountDeps.findUserByEmail(normaliseEmail(newEmail))]);
  return { user, ...planEmailChange({ user, profile, newEmail, takenBy, mail: accountDeps.mailChoice(), now: accountDeps.now() }) };
};

// Applies a plan from loadEmailChange. -> lines describing what was done.
export const applyEmailChange = async ({ user, oldEmail, newEmail, profileUpdate, notice }, { database = "", account = scriptAccount() } = {}) => {
  const now = accountDeps.now();
  let updated;
  try {
    // Only if the account still has the old email (nothing changed since the plan).
    updated = await accountDeps.updateUser(
      { _id: user._id, email: oldEmail },
      {
        // passwordChangedAt ends every session issued before now (middleware/auth.js).
        $set: { email: newEmail, passwordChangedAt: now, resetAttempts: 0 },
        $unset: { inviteTokenHash: 1, inviteExpiresAt: 1, resetCodeHash: 1, resetExpiresAt: 1 },
      }
    );
  } catch (error) {
    if (error?.code === 11000) throw new Error(`${newEmail} was taken by another account just now. Nothing was changed.`);
    throw error;
  }
  if (!updated) throw new Error("The account changed while this ran (its email is no longer the old one). Nothing was changed.");

  const done = [`Sign-in email changed: ${oldEmail} -> ${newEmail}. Every session of this account has ended.`];
  if (profileUpdate) {
    const r = await accountDeps.updateProfile({ user: user._id, "contact.personalEmail": oldEmail }, { $set: { "contact.personalEmail": newEmail } });
    done.push(r?.modifiedCount ? "The employee profile's personal email changed too (it was the old sign-in email)." : "The employee profile's personal email had changed meanwhile: left as it is.");
  }

  let channel = "";
  if (notice.send) {
    try {
      await accountDeps.sendMail({ to: oldEmail, ...emailChangedMessage({ oldEmail, newEmail }) });
      channel = "email";
      done.push(`Notice sent to the old address (${maskEmail(oldEmail)}).`);
    } catch (error) {
      done.push(`Notice to the old address failed: ${error?.message || "error"}. The change itself is done.`);
    }
  } else {
    done.push(`Notice ${notice.why}.`);
  }

  await accountDeps.audit({
    user: user._id,
    userEmail: newEmail,
    action: "email_changed",
    oldEmail,
    newEmail,
    channel,
    via: "script",
    scriptAccount: account,
    database,
    note: profileUpdate ? "employee personal email changed too" : "",
    performedAt: now,
  });
  done.push("Written to the account audit.");
  return done;
};

// ---------------- Deactivate / reactivate an account ----------------

const PROFILE_OFF = "inactive";

// setUserActive.js arguments -> { email, mode, dryRun } or { error }.
export const parseActiveArgs = (argv) => {
  const dryRun = argv.includes("--dry-run");
  const modes = argv.filter((a) => a === "--deactivate" || a === "--activate");
  const unknown = argv.filter((a) => a.startsWith("-") && !["--dry-run", "--deactivate", "--activate"].includes(a));
  const rest = argv.filter((a) => !a.startsWith("-"));
  if (unknown.length) return { error: `Unknown option ${unknown[0]}.` };
  if (modes.length !== 1) return { error: "Say exactly one of --deactivate or --activate." };
  if (rest.length !== 1) return { error: "Give exactly one email." };
  return { email: rest[0], mode: modes[0].slice(2), dryRun };
};

// mode "deactivate" | "activate". Pure.
//   user    { _id, name, email, role, isActive }
//   profile the linked Employee ({ employeeId, employmentStatus }) or null
// -> { error } or { mode, lines, profileUpdate }
export const planActiveChange = ({ user, profile = null, mode }) => {
  if (!["deactivate", "activate"].includes(mode)) return { error: "Say --deactivate or --activate. Nothing was changed." };
  if (!user) return { error: "No account with that email. Nothing was changed." };
  const active = user.isActive !== false;
  if (mode === "deactivate" && !active) return { error: `${user.email} is already deactivated. Nothing was changed.` };
  if (mode === "activate" && active) return { error: `${user.email} is already active. Nothing was changed.` };
  const status = profile?.employmentStatus || "";
  // The Employees page's Deactivate switches both off together; nothing
  // today switches both on together except the lifecycle's Rejoin.
  const profileUpdate = Boolean(mode === "deactivate" && profile && status !== PROFILE_OFF);
  const profileLine = !profile
    ? "Employee profile: none (works the same without one)"
    : mode === "deactivate"
      ? profileUpdate
        ? `Employee profile: ${profile.employeeId}, status ${status} -> inactive (the same as Deactivate on the Employees page, which switches both off)`
        : `Employee profile: ${profile.employeeId}, status already ${status}: unchanged`
      : `Employee profile: ${profile.employeeId}, status ${status || "?"}: unchanged. Only the sign-in comes back; ${status === PROFILE_OFF || status === "terminated" ? "to bring the person back as an employee, HR uses Rejoin on the Employees page (that also turns the sign-in on)" : "the profile is already in use"}`;
  const lines = [
    `Account:          ${user.name || "(no name)"} <${user.email}> · account type ${user.role || "?"} · now ${active ? "active" : "deactivated"}`,
    mode === "deactivate"
      ? "Change:           deactivate: the account can't sign in, and every current session ends at once"
      : "Change:           reactivate: the account can sign in again with its existing password (or Forgot password)",
    profileLine,
    mode === "deactivate" ? "Safety:           refused if it would leave no active account able to manage roles (role.manage)" : "Safety:           roles and permissions are unchanged",
    "Password:         not touched; nothing about it is shown or stored",
  ];
  return { mode, profileUpdate, lines };
};

export const loadActiveChange = async ({ email, mode }) => {
  const user = await accountDeps.findUserByEmail(normaliseEmail(email));
  if (!user) return planActiveChange({ user: null, mode });
  const profile = await accountDeps.findProfile(user._id);
  const plan = planActiveChange({ user, profile, mode });
  if (!plan.error && mode === "deactivate") {
    try {
      await accountDeps.assertCanDeactivate(user._id);
    } catch (error) {
      return { error: `${error?.message || "Refused."} Nothing was changed.` };
    }
  }
  return { user, profile, ...plan };
};

export const applyActiveChange = async ({ user, mode, profileUpdate }, { database = "", account = scriptAccount() } = {}) => {
  const now = accountDeps.now();
  const deactivate = mode === "deactivate";
  // Checked again right before the change.
  if (deactivate) await accountDeps.assertCanDeactivate(user._id);
  const updated = await accountDeps.updateUser(
    { _id: user._id, isActive: deactivate ? { $ne: false } : false },
    deactivate
      ? // passwordChangedAt ends every session issued before now (middleware/auth.js).
        { $set: { isActive: false, passwordChangedAt: now, resetAttempts: 0 }, $unset: { resetCodeHash: 1, resetExpiresAt: 1 } }
      : { $set: { isActive: true } }
  );
  if (!updated) throw new Error("The account changed while this ran. Nothing was changed.");
  const done = [deactivate ? `${user.email} deactivated; every session has ended.` : `${user.email} can sign in again.`];
  if (profileUpdate) {
    const r = await accountDeps.updateProfile({ user: user._id, employmentStatus: { $ne: PROFILE_OFF } }, { $set: { employmentStatus: PROFILE_OFF } });
    done.push(r?.modifiedCount ? "Employee profile status set to inactive." : "Employee profile status had changed meanwhile: left as it is.");
  }
  await accountDeps.audit({
    user: user._id,
    userEmail: user.email,
    action: deactivate ? "account_deactivated" : "account_activated",
    via: "script",
    scriptAccount: account,
    database,
    note: profileUpdate ? "employee profile status set to inactive" : "",
    performedAt: now,
  });
  done.push("Written to the account audit.");
  return done;
};
// ---------------- The first HR account ----------------

// createFirstHr.js arguments -> { email, name, employeeId, joiningDate, department, designation, dryRun } or { error }.
export const parseFirstHrArgs = (argv) => {
  const out = { dryRun: false };
  const flags = { "--name": "name", "--employee-id": "employeeId", "--joining-date": "joiningDate", "--department": "department", "--designation": "designation" };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (flags[a]) {
      if (argv[i + 1] === undefined || argv[i + 1].startsWith("--")) return { error: `${a} needs a value.` };
      out[flags[a]] = argv[i + 1];
      i += 1;
    } else if (a.startsWith("-")) return { error: `Unknown option ${a}.` };
    else rest.push(a);
  }
  if (rest.length !== 1) return { error: "Give exactly one email." };
  out.email = rest[0];
  return out;
};

// args: { email, name, employeeId, joiningDate, department, designation }
// state: { activeHr: [emails], emailTaken, hrRole, permissionCount, missingPermissions: [codes], employeeIdTaken }
// -> { error } or { lines }
export const planFirstHr = (args, state) => {
  const email = normaliseEmail(args.email);
  const name = String(args.name || "").trim();
  if (!EMAIL.test(email)) return { error: `"${args.email}" isn't an email address. Nothing was changed.` };
  const placeholder = placeholderReason(email);
  if (placeholder) return { error: `${email} looks like a placeholder (${placeholder}). Use the HR person's real, working email. Nothing was changed.` };
  if (name.length < 2) return { error: 'Give the HR person\'s full name: --name "First Last". Nothing was changed.' };
  if (!state.permissionCount || !state.hrRole) return { error: "The roles and permissions aren't set up yet. Run init:permissions first (dry run, then for real). Nothing was changed." };
  if (state.hrRole.isActive === false) return { error: "The HR role is inactive. Nothing was changed." };
  if (state.missingPermissions?.length) {
    return { error: `The HR role doesn't have ${state.missingPermissions.join(", ")} yet. Run init:permissions first. Nothing was changed.` };
  }
  if (state.activeHr?.length) {
    return { error: `An active HR account already exists (${state.activeHr.length}). This script only makes the first one; that HR adds others in the app. Nothing was changed.` };
  }
  if (state.emailTaken) return { error: `${email} is already the sign-in email of an account. Nothing was changed.` };

  const wantsProfile = Boolean(args.employeeId || args.joiningDate);
  if (wantsProfile) {
    if (!args.employeeId || !args.joiningDate) return { error: "For an employee profile give both --employee-id and --joining-date YYYY-MM-DD. Nothing was changed." };
    if (!DATE.test(args.joiningDate) || Number.isNaN(new Date(`${args.joiningDate}T00:00:00+05:30`).getTime())) return { error: "--joining-date must be YYYY-MM-DD. Nothing was changed." };
    if (state.employeeIdTaken) return { error: `The employee ID ${args.employeeId} is already used. Nothing was changed.` };
  }
  const lines = [
    `HR account:       ${name} <${email}>, account type hr, linked to the HR role`,
    "Password:         none anyone knows (a random one, not shown or stored); the HR person sets their own with \"Forgot password?\" on the sign-in page",
    wantsProfile
      ? `Employee profile: ${args.employeeId}, department ${args.department || "HR"}, designation ${args.designation || "HR"}, joining ${args.joiningDate} (for their own attendance and leave; HR completes it on the Employees page)`
      : "Employee profile: none (without one this HR can't mark their own attendance or apply for leave; run again with --employee-id and --joining-date to add one now)",
  ];
  return { email, name, wantsProfile, lines };
};

export const loadFirstHr = async (args) => {
  const [hrRole, permissionCount] = await Promise.all([accountDeps.hrRole(), accountDeps.permissionCount()]);
  const essentials = await accountDeps.permissionIds(HR_ESSENTIAL_PERMISSIONS);
  const held = new Set((hrRole?.permissions || []).map(String));
  const missingPermissions = HR_ESSENTIAL_PERMISSIONS.filter((code) => {
    const permission = essentials.find((p) => p.code === code);
    return !permission || !held.has(String(permission._id));
  });
  const email = normaliseEmail(args.email);
  const [activeHr, emailTaken, employeeIdTaken] = await Promise.all([
    accountDeps.activeHrAccounts(hrRole?._id),
    email ? accountDeps.findUserByEmail(email) : null,
    args.employeeId ? accountDeps.employeeIdTaken(String(args.employeeId).trim()) : null,
  ]);
  const state = { hrRole, permissionCount, missingPermissions, activeHr: (activeHr || []).map((u) => u.email), emailTaken: Boolean(emailTaken), employeeIdTaken: Boolean(employeeIdTaken) };
  return { state, ...planFirstHr(args, state) };
};

export const applyFirstHr = async ({ email, name, wantsProfile, state }, args, { database = "", account = scriptAccount() } = {}) => {
  const now = accountDeps.now();
  const user = await accountDeps.createUser({ name, email, role: "hr", roles: [state.hrRole._id], mustSetPassword: false, isActive: true });
  const done = [`HR account created: ${name} <${email}>.`];
  if (wantsProfile) {
    try {
      await accountDeps.createProfile({
        employeeId: String(args.employeeId).trim(),
        user: user._id,
        department: args.department || "HR",
        designation: args.designation || "HR",
        joiningDate: new Date(`${args.joiningDate}T00:00:00+05:30`),
      });
      done.push(`Employee profile ${String(args.employeeId).trim()} created.`);
    } catch (error) {
      await accountDeps.removeUser(user._id);
      throw new Error(`The employee profile couldn't be created (${error?.message || "error"}), so the account was removed again. Nothing was changed.`);
    }
  }
  await accountDeps.audit({
    user: user._id,
    userEmail: email,
    action: "first_hr_created",
    via: "script",
    scriptAccount: account,
    database,
    note: wantsProfile ? `with employee profile ${String(args.employeeId).trim()}` : "no employee profile",
    performedAt: now,
  });
  done.push("Written to the account audit.");
  done.push('Next: the HR person opens the sign-in page, "Forgot password?", and sets their own password from the emailed code.');
  return done;
};
