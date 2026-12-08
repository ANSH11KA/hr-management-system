// Announcements.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as announcement from "../modules/announcements/controllers/announcement.js";
import { manageAnnouncements } from "./shared.js";

const r = Router();

// =====================================
// HR ANNOUNCEMENTS
// announcement.manage to manage (HR by default), announcement.read to read
// =====================================

// HR: Create announcement
r.post(
  "/announcements",
  protect,
  manageAnnouncements,
  announcement.createAnnouncement
);

// HR: View all announcements (including drafts)
r.get(
  "/announcements",
  protect,
  manageAnnouncements,
  announcement.listAnnouncements
);

// Employee / Manager: View published announcements only
// HR / Manager / Employee: View published announcements
r.get(
  "/announcements/employee",
  protect,
  requirePermission("announcement.read"),
  announcement.listPublishedAnnouncements
);

// Read (the viewer, live and meant for them) / who has read it (HR, CSV)
r.post("/announcements/:id/read", protect, requirePermission("announcement.read"), announcement.markAnnouncementRead);
r.get("/announcements/:id/reads", protect, manageAnnouncements, announcement.announcementReads);

// One announcement: HR any (with history), others a live one meant for them
r.get("/announcements/:id", protect, requireAnyPermission("announcement.manage", "announcement.read"), announcement.getAnnouncement);

// HR: edit, publish, archive (/deactivate kept for older clients)
r.put("/announcements/:id", protect, manageAnnouncements, announcement.updateAnnouncement);
r.post("/announcements/:id/publish", protect, manageAnnouncements, announcement.publishAnnouncement);
r.patch("/announcements/:id/archive", protect, manageAnnouncements, announcement.archiveAnnouncement);
r.patch("/announcements/:id/deactivate", protect, manageAnnouncements, announcement.archiveAnnouncement);

export default r;
