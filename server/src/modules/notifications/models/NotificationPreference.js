import mongoose from "mongoose";

// A user's notification preferences: per category whether email is wanted
// (in-app is always on). A category not listed uses its default
// (services/notificationCategories.js). One document per user.
const notificationPreferenceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    // { [category]: { email: Boolean } }
    categories: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Every change: who, when and what was turned on or off.
    history: [
      {
        at: { type: Date, default: Date.now },
        by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        changes: { type: mongoose.Schema.Types.Mixed, default: {} },
        _id: false,
      },
    ],
  },
  { timestamps: true, minimize: false }
);

export default mongoose.models.NotificationPreference || mongoose.model("NotificationPreference", notificationPreferenceSchema);
