import mongoose from "mongoose";

import { makeAppendOnly } from "../../../shared/utils/appendOnly.js";

// PasswordAudit: append-only trail of password events on one account.
// Never holds a code, a password or a hash: who, what, when.
//   reset_code_sent  a reset code was sent (Forgot password)
//   reset_by_code    the password was set with a reset code
//   changed          the user changed it while signed in
// The access audit (AccessAudit) is for roles and permissions only.

export const PASSWORD_ACTIONS = Object.freeze(["reset_code_sent", "reset_by_code", "changed"]);

const passwordAuditSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    userEmail: { type: String, default: "", immutable: true },
    action: { type: String, enum: PASSWORD_ACTIONS, required: true, immutable: true },
    channel: { type: String, default: "", immutable: true }, // how a code or notice went out
    performedAt: { type: Date, required: true, default: Date.now, immutable: true },
  },
  { collection: "passwordaudits", versionKey: false, strict: "throw" }
);

passwordAuditSchema.index({ user: 1, performedAt: -1 }, { name: "password_audit_by_user" });

makeAppendOnly(passwordAuditSchema, "Password audit");

const PasswordAudit = mongoose.models.PasswordAudit || mongoose.model("PasswordAudit", passwordAuditSchema);

export default PasswordAudit;
