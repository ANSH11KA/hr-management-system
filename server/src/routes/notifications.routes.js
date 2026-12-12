// Notifications, settings and reminder jobs.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permission.js";
import * as notification from "../modules/notifications/controllers/notification.js";

const r = Router();

// =====================================
// NOTIFICATIONS
// =====================================

// Own notifications and unread count (HR also sees the shared HR inbox;
// notifications/controllers/notification.js inboxFilter)
r.get(
  "/notifications",
  protect,
  requirePermission("notification.own.read"),
  notification.getNotifications
);

// My notification settings (email per category)
r.get("/notifications/preferences", protect, requirePermission("notification.own.read"), notification.myPreferences);
r.put("/notifications/preferences", protect, requirePermission("notification.own.read"), notification.updateMyPreferences);

// Jobs (notification.jobs.run): the daily jobs (leave credits, missed
// check-outs, expiry reminders; the API also runs them itself, see
// jobs/jobScheduler.js) and the reminder jobs (by hand only). Run now
// runs one (jobs/jobRunner.js).
r.get("/notifications/jobs", protect, requirePermission("notification.jobs.run"), notification.reminderJobs);
r.post("/notifications/jobs/:job/run", protect, requirePermission("notification.jobs.run"), notification.runReminderJob);

// Mark one of them as read
r.patch(
  "/notifications/:id/read",
  protect,
  requirePermission("notification.own.read"),
  notification.markNotificationRead
);

export default r;
