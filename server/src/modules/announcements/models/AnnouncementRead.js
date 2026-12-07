import mongoose from "mongoose";

// That a user has read an announcement (one per announcement and user).
// employee: their employee record, if they have one (for HR's report).
const announcementReadSchema = new mongoose.Schema(
  {
    announcement: { type: mongoose.Schema.Types.ObjectId, ref: "Announcement", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    readAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: false }
);

announcementReadSchema.index({ announcement: 1, user: 1 }, { unique: true, name: "one_read_per_user" });
announcementReadSchema.index({ user: 1, announcement: 1 });

export default mongoose.models.AnnouncementRead || mongoose.model("AnnouncementRead", announcementReadSchema);
