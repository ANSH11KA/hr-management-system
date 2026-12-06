
import mongoose from "mongoose";

import Notification from "../../../modules/notifications/models/Notification.js";

const isHrUser = (user) =>
  user?.role === "hr" || (user?.roles || []).some((role) => role && role.isActive !== false && role.code === "hr");

// Everyone: notifications addressed to them. HR also: the shared HR inbox
// (recipientRole "hr", recipient null).
export const inboxFilter = (user) =>
  isHrUser(user)
    ? { $or: [{ recipientRole: "hr", recipient: null }, { recipient: user._id }] }
    : { recipient: user._id };
import { wrap } from "../../../shared/utils/wrap.js";

// =====================================
// GET HR NOTIFICATIONS
// GET /api/notifications
// =====================================

export const getNotifications = wrap(async (req, res) => {
  const limit = Math.min(
    Math.max(Number(req.query.limit) || 50, 1),
    100
  );

  const [notifications, unreadCount, totalCount] =
    await Promise.all([
      Notification.find(inboxFilter(req.user))
        .populate({
          path: "employee",
          select:
            "employeeId department designation personal.firstName personal.middleName personal.lastName",
        })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),

      Notification.countDocuments({
        ...inboxFilter(req.user),
        isRead: false,
      }),

      Notification.countDocuments(inboxFilter(req.user)),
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
          ...inboxFilter(req.user),
        },
        {
          $set: {
            isRead: true,
            readAt: new Date(),
          },
        },
        {
          new: true,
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
