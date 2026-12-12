import mongoose from "mongoose";

import { makeAppendOnly } from "../../../shared/utils/appendOnly.js";

// AccountAudit: append-only trail of sign-in events on one account. Never
// holds a code, a password or a hash: who, what, when, how.
//   reset_code_sent   a Forgot password code was sent
//   reset_by_code     the password was set with a reset code
//   password_changed  the user changed it while signed in
//   email_changed     the sign-in email was changed (scripts/setUserEmail.js)
//   first_hr_created  the first HR account was made (scripts/createFirstHr.js)
//   account_deactivated / account_activated  (scripts/setUserActive.js)
// Roles and permissions are in AccessAudit.

export const ACCOUNT_ACTIONS = Object.freeze(["reset_code_sent", "reset_by_code", "password_changed", "email_changed", "first_hr_created", "account_deactivated", "account_activated"]);

const accountAuditSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    userEmail: { type: String, default: "", immutable: true },
    action: { type: String, enum: ACCOUNT_ACTIONS, required: true, immutable: true },
    // email_changed: the old and new sign-in email.
    oldEmail: { type: String, default: "", immutable: true },
    newEmail: { type: String, default: "", immutable: true },
    // How a code or notice went out ("email"), if any.
    channel: { type: String, default: "", immutable: true },
    // "screen" (the app) or "script" (a script run on a computer).
    via: { type: String, enum: ["screen", "script"], default: "screen", immutable: true },
    scriptAccount: { type: String, default: "", immutable: true },
    database: { type: String, default: "", immutable: true },
    note: { type: String, default: "", maxlength: 500, immutable: true },
    performedAt: { type: Date, required: true, default: Date.now, immutable: true },
  },
  { collection: "accountaudits", versionKey: false, strict: "throw" }
);

accountAuditSchema.index({ user: 1, performedAt: -1 }, { name: "account_audit_by_user" });

makeAppendOnly(accountAuditSchema, "Account audit");

const AccountAudit = mongoose.models.AccountAudit || mongoose.model("AccountAudit", accountAuditSchema);

export default AccountAudit;
