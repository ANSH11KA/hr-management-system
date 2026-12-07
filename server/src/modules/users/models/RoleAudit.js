import mongoose from "mongoose";

// ------------------------------------------------------------------
// RoleAudit: append-only audit trail for role changes.
//
// Written only by the role service, in the same transaction as the role
// change, using the array form so the session is applied:
//     await RoleAudit.create([entry], { session });
// (Model.create(entry, { session }) would treat { session } as a second
//  document; strict: "throw" makes that fail instead of writing it.)
//
// Protected (verified against Mongoose 9.12.2):
//   - save() of an existing entry                       -> rejected
//   - updateOne / updateMany / findOneAndUpdate (+ById)  -> rejected
//   - replaceOne / findOneAndReplace                     -> rejected
//   - deleteOne / deleteMany / findOneAndDelete (+ById)  -> rejected
//   - doc.updateOne() / doc.deleteOne()                  -> rejected
//   - bulkWrite() with any operation that is not exactly
//     { insertOne: ... }                                 -> rejected
//   - bulkSave() of a modified entry (runs pre("save")
//     and then bulkWrite())                              -> rejected
//   - every field is immutable, and unknown fields throw.
//
// NOT protected. This is application-level protection, not a
// database-level tamper-proof guarantee:
//   - New entries can still be added through create(), save() of a new
//     document, insertMany() and bulkWrite([{ insertOne }]). Append-only
//     prevents changing or removing entries, not adding false ones.
//   - Any call can skip user middleware with { middleware: false }.
//   - Direct driver access (RoleAudit.collection.*, mongoose.connection.db)
//     bypasses Mongoose entirely.
//   - An aggregation with $out or $merge targeting this collection.
//   - Dropping the collection or the database.
//   - Anyone with database credentials (Atlas, Compass, mongosh, restores).
// Only restricting the database user's privileges on this collection
// would protect against these.
// ------------------------------------------------------------------

// Snapshot of the editable state of a role, before or after a change.
const roleSnapshotSchema = new mongoose.Schema(
    {
        name: { type: String },
        description: { type: String },
        // Permission codes (not IDs), so history stays readable
        // even if a permission is later deactivated.
        permissions: { type: [String], default: undefined },
        isActive: { type: Boolean },
    },
    { _id: false, strict: "throw" }
);

const roleAuditSchema = new mongoose.Schema(
    {
        role: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Role",
            required: true,
            immutable: true,
        },
        // Copy of the role code, so entries remain readable on their own.
        roleCode: {
            type: String,
            required: true,
            immutable: true,
        },
        action: {
            type: String,
            enum: ["created", "updated", "activated", "deactivated"],
            required: true,
            immutable: true,
        },
        performedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true,
        },
        performedAt: {
            type: Date,
            required: true,
            default: Date.now,
            immutable: true,
        },
        // null for "created".
        before: {
            type: roleSnapshotSchema,
            default: null,
            immutable: true,
        },
        after: {
            type: roleSnapshotSchema,
            required: true,
            immutable: true,
        },
        // Set when the role was created as a copy of another.
        copiedFrom: {
            type: String,
            default: "",
            immutable: true,
        },
        // Required when the change adds or removes a sensitive permission.
        reason: {
            type: String,
            default: "",
            maxlength: 500,
            immutable: true,
        },
        sensitive: {
            type: Boolean,
            default: false,
            immutable: true,
        },
    },
    {
        collection: "roleaudits",
        versionKey: false,
        strict: "throw",
    }
);

roleAuditSchema.index(
    { role: 1, performedAt: -1 },
    { name: "role_audit_by_role" }
);

roleAuditSchema.index(
    { performedAt: -1 },
    { name: "role_audit_newest_first" }
);

// ------------------------------------------------------------------
// Append-only middleware
// ------------------------------------------------------------------

const appendOnlyError = () => {
    const error = new Error("Role audit entries are append-only.");
    // Only reachable through a server-code bug, never through API input.
    error.statusCode = 500;
    return error;
};

function rejectWrite() {
    throw appendOnlyError();
}

// 1. Document save: only the first insert of a new entry is allowed.
roleAuditSchema.pre("save", function () {
    if (!this.isNew) {
        throw appendOnlyError();
    }
});

// 2. Query-based updates, replacements and deletes.
roleAuditSchema.pre(
    [
        "updateOne",
        "updateMany",
        "findOneAndUpdate",
        "replaceOne",
        "findOneAndReplace",
        "deleteOne",
        "deleteMany",
        "findOneAndDelete",
    ],
    { document: false, query: true },
    rejectWrite
);

// 3. Document-level doc.updateOne() and doc.deleteOne().
roleAuditSchema.pre(
    ["updateOne", "deleteOne"],
    { document: true, query: false },
    rejectWrite
);

// 4. Model.bulkWrite() (also used internally by bulkSave()):
//    every operation must contain exactly one key, and that key
//    must be its own "insertOne" property.
roleAuditSchema.pre("bulkWrite", function (ops) {
    if (
        !Array.isArray(ops) ||
        ops.some(
            (op) =>
                !op ||
                Object.keys(op).length !== 1 ||
                !Object.prototype.hasOwnProperty.call(op, "insertOne")
        )
    ) {
        throw appendOnlyError();
    }
});

const RoleAudit =
    mongoose.models.RoleAudit ||
    mongoose.model("RoleAudit", roleAuditSchema);

export default RoleAudit;
