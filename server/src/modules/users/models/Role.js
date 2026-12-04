import mongoose from "mongoose";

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
            match: /^[a-z0-9_-]+$/,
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

const Role =
    mongoose.models.Role || mongoose.model("Role", roleSchema);

export default Role;