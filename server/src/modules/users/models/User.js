
import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },

    // Legacy single role. Retained for backward compatibility.
    role: {
      type: String,
      enum: ["hr", "manager", "employee"],
      default: "employee",
      required: true,
    },

    // Multiple roles assigned to this user.
    roles: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Role",
      },
    ],

    // Additional permissions granted directly to this user.
    directPermissions: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Permission",
      },
    ],

    // Permissions explicitly denied to this user.
    deniedPermissions: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Permission",
      },
    ],

    isActive: {
      type: Boolean,
      default: true,
    },

    // Invite to set a password (Create employee: HR never types one).
    // Until it's used, passwordHash is a random value nobody knows.
    // Only a SHA-256 hash of the token is stored (users/services/inviteService.js).
    mustSetPassword: { type: Boolean, default: false },
    inviteTokenHash: { type: String, default: null, select: false },
    inviteExpiresAt: { type: Date, default: null },

    // When the password was last set (invite accepted, reset script).
    // Sign-in tokens issued before it are refused (middleware/auth.js).
    passwordChangedAt: { type: Date, default: null },

    // Forgot password: one 6-digit code at a time (auth/services/
    // passwordService.js). Only an HMAC of the code is stored; 10 minutes,
    // single use, at most 5 wrong tries. A new request replaces it.
    resetCodeHash: { type: String, default: null, select: false },
    resetExpiresAt: { type: Date, default: null, select: false },
    resetAttempts: { type: Number, default: 0, select: false },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ inviteTokenHash: 1 }, { sparse: true, name: "invite_token" });

const User =
  mongoose.models.User || mongoose.model("User", userSchema);

export default User;
