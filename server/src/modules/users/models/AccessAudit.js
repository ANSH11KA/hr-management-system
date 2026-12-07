import mongoose from "mongoose";

import { makeAppendOnly } from "../../../shared/utils/appendOnly.js";

// AccessAudit: append-only trail of changes to one user's access (roles
// assigned or removed, single permissions granted or denied, grants and
// denials removed). Role changes themselves are in RoleAudit.
//
// Written by accessService (the User access screens) and by
// scripts/grantPermission.js, in the same transaction as the change.
// Codes, not ids, so entries stay readable on their own.

const accessStateSchema = new mongoose.Schema(
  {
    roles: { type: [String], default: undefined },
    directPermissions: { type: [String], default: undefined },
    deniedPermissions: { type: [String], default: undefined },
  },
  { _id: false, strict: "throw" }
);

export const ACCESS_ACTIONS = Object.freeze([
  "role_assigned",
  "role_removed",
  "permission_granted",
  "permission_denied",
  "grant_removed",
  "denial_removed",
]);

const accessAuditSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    userEmail: { type: String, default: "", immutable: true },
    action: { type: String, enum: ACCESS_ACTIONS, required: true, immutable: true },
    // The role or permission the change is about.
    roleCode: { type: String, default: "", immutable: true },
    permission: { type: String, default: "", immutable: true },
    sensitive: { type: Boolean, default: false, immutable: true },
    reason: { type: String, default: "", maxlength: 500, immutable: true },
    before: { type: accessStateSchema, required: true, immutable: true },
    after: { type: accessStateSchema, required: true, immutable: true },
    // Who: a signed-in user (via "screen"), or a script run on a computer.
    via: { type: String, enum: ["screen", "script"], required: true, immutable: true },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, immutable: true },
    scriptAccount: { type: String, default: "", immutable: true },
    database: { type: String, default: "", immutable: true },
    performedAt: { type: Date, required: true, default: Date.now, immutable: true },
  },
  { collection: "accessaudits", versionKey: false, strict: "throw" }
);

accessAuditSchema.index({ user: 1, performedAt: -1 }, { name: "access_audit_by_user" });
accessAuditSchema.index({ performedAt: -1 }, { name: "access_audit_newest_first" });

makeAppendOnly(accessAuditSchema, "Access audit");

const AccessAudit = mongoose.models.AccessAudit || mongoose.model("AccessAudit", accessAuditSchema);

export default AccessAudit;
