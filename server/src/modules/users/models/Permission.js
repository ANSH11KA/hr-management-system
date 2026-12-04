import mongoose from "mongoose";

const permissionSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },

    code: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9_.-]+$/,
    },

    module: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },

    action: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },

    description: {
      type: String,
      trim: true,
      default: "",
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  { timestamps: true }
);

permissionSchema.index(
  { code: 1 },
  { unique: true, name: "unique_permission_code" }
);

const Permission =
  mongoose.models.Permission ||
  mongoose.model("Permission", permissionSchema);

export default Permission;