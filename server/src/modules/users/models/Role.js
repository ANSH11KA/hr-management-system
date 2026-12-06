import mongoose from "mongoose";

// Audit history is NOT stored on the role document.
// It lives in the insert-only RoleAudit collection (models/RoleAudit.js),
// so role documents can be edited without putting audit entries at risk.

const roleSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 80,
        },
        code: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            // Starts with a letter; 2-40 characters of a-z, 0-9, "_" or "-".
            match: /^[a-z][a-z0-9_-]{1,39}$/,
            // A role code never changes after creation.
            immutable: true,
        },
        description: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500,
        },
        permissions: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Permission",
            },
        ],
        isSystem: {
            type: Boolean,
            default: false,
        },
        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

roleSchema.index(
    { code: 1 },
    { unique: true, name: "unique_role_code" }
);

// Case-insensitive unique role name, enforced by MongoDB.
// "Recruiter" and "recruiter" cannot both exist, even under concurrent requests.
// Queries that check for duplicates must use the same collation.
export const ROLE_NAME_COLLATION = Object.freeze({ locale: "en", strength: 2 });

roleSchema.index(
    { name: 1 },
    {
        unique: true,
        name: "unique_role_name_ci",
        collation: ROLE_NAME_COLLATION,
    }
);

const Role =
    mongoose.models.Role || mongoose.model("Role", roleSchema);

export default Role;