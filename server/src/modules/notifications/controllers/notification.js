
import mongoose from "mongoose";

import Notification from "../../../modules/notifications/models/Notification.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { getPreferences, savePreferences } from "../services/notificationPreferences.js";
import { listJobs, runJob } from "../jobs/jobRunner.js";
import { schedulerState } from "../jobs/jobScheduler.js";

// The notifications a user may see and mark read:
//   everyone                 those addressed to them (recipient = their id)
//   with notification.read   also the shared HR inbox (recipientRole "hr",
//                            recipient null), e.g. late arrivals
// Never notifications addressed to someone else.
export const inboxFilter = (user, permissions = []) => {
  if (!user?._id) throw Object.assign(new Error("Authentication required."), { statusCode: 401 });
  return permissions.includes("notification.read")
    ? { $or: [{ recipientRole: "hr", recipient: null }, { recipient: user._id }] }
    : { recipient: user._id };
};

// req.permissions when a route set it, else the user's codes.
const permissionsOf = async (req) => req.permissions ?? getUserPermissionCodes(req.user._id, { user: req.user });

// =====================================
// GET OWN NOTIFICATIONS (and the HR inbox with notification.read)
// GET /api/notifications
// =====================================

export const getNotifications = wrap(async (req, res) => {
  const filter = inboxFilter(req.user, await permissionsOf(req));
  const limit = Math.min(
    Math.max(Number(req.query.limit) || 50, 1),
    100
  );

  const [notifications, unreadCount, totalCount] =
    await Promise.all([
      Notification.find(filter)
        .populate({
          path: "employee",
          select:
            "employeeId department designation personal.firstName personal.middleName personal.lastName",
        })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),

      Notification.countDocuments({
        ...filter,
        isRead: false,
      }),

      Notification.countDocuments(filter),
    ]);

  return res.json({
    notifications,
    unreadCount,
    totalCount,
  });
});

// =====================================
// MARK NOTIFICATION AS READ
// PATCH /api/notifications/:id/read
// =====================================

export const markNotificationRead = wrap(
  async (req, res) => {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid notification ID.",
      });
    }

    const notification =
      await Notification.findOneAndUpdate(
        {
          _id: id,
          ...inboxFilter(req.user, await permissionsOf(req)),
        },
        {
          $set: {
            isRead: true,
            readAt: new Date(),
          },
        },
        {
          returnDocument: "after",
        }
      ).lean();

    if (!notification) {
      return res.status(404).json({
        message: "Notification not found.",
      });
    }

    return res.json({
      message: "Notification marked as read.",
      notification,
    });
  }
);

// =====================================
// MY NOTIFICATION SETTINGS
// GET /api/notifications/preferences
// PUT /api/notifications/preferences { categories: { leave: { email: false } } }
// In-app is always on; email per category (payslip email always on).
// =====================================

export const myPreferences = wrap(async (req, res) => {
  res.json({ preferences: await getPreferences(req.user._id) });
});

export const updateMyPreferences = wrap(async (req, res) => {
  res.json(await savePreferences(req.user._id, req.body?.categories));
});

// GET /notifications/jobs: the reminder jobs (none scheduled) and their
// last runs.
export const reminderJobs = wrap(async (req, res) => {
  res.json(await listJobs({ automatic: schedulerState.enabled, lastCheckAt: schedulerState.lastCheckAt }));
});

// POST /notifications/jobs/:job/run: run one now ("Run now"). Every job is
// safe to run again. A job that fails answers 200 with status "failed" and
// its message (the run is recorded either way); 409 while it is running.
export const runReminderJob = wrap(async (req, res) => {
  const out = await runJob(req.params.job, { by: req.user._id, trigger: "manual" });
  const message = out.status === "done" ? `Done: ${out.summary}.` : `It failed: ${out.error || "unknown error"}`;
  res.json({ message, ...out });
});
