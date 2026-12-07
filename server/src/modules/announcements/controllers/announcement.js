
import mongoose from "mongoose";

import { wrap } from "../../../shared/utils/wrap.js";

import {
  validateAnnouncementData,
  createAnnouncement as createAnnouncementService,
  listAnnouncements as listAnnouncementsService,
  getAnnouncement as getAnnouncementService,
  updateAnnouncement as updateAnnouncementService,
  deactivateAnnouncement as deactivateAnnouncementService,
  listPublishedAnnouncements as listPublishedAnnouncementsService,
} from "../services/announcementService.js";

// Drafts and inactive announcements: announcement.manage (HR by default),
// from the permissions the route set, not the role name.
const canManage = (req) => (req.permissions || []).includes("announcement.manage");

// HR creates an announcement.
export const createAnnouncement = wrap(async (req, res) => {
  const { data, errors } = validateAnnouncementData(req.body);

  if (Object.keys(errors).length) {
    return res.status(400).json({
      message: "Please correct the announcement details.",
      errors,
    });
  }

  if (data.expiresAt && data.expiresAt <= new Date()) {
    return res.status(400).json({
      message: "Expiry date must be in the future.",
    });
  }

  const announcement = await createAnnouncementService(
    data,
    req.user._id
  );

  return res.status(201).json({
    message: "Announcement created successfully.",
    announcement,
  });
});

// HR views all announcements; other permitted roles see published announcements.
export const listAnnouncements = wrap(async (req, res) => {
  const isAdmin = canManage(req);

  const announcements = await listAnnouncementsService(isAdmin);

  return res.json({
    announcements,
    total: announcements.length,
  });
});

// View a single announcement.
export const getAnnouncement = wrap(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      message: "Invalid announcement ID.",
    });
  }

  const announcement = await getAnnouncementService(
    id,
    canManage(req)
  );

  if (!announcement) {
    return res.status(404).json({
      message: "Announcement not found.",
    });
  }

  return res.json({ announcement });
});

// HR edits an existing announcement.
export const updateAnnouncement = wrap(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      message: "Invalid announcement ID.",
    });
  }

  const { data, errors } = validateAnnouncementData(
    req.body,
    true
  );

  if (Object.keys(errors).length) {
    return res.status(400).json({
      message: "Please correct the announcement details.",
      errors,
    });
  }

  const result = await updateAnnouncementService(
    id,
    data,
    req.user._id
  );

  if (result.notFound) {
    return res.status(404).json({
      message: "Announcement not found.",
    });
  }

  if (result.invalidExpiry) {
    return res.status(400).json({
      message: "A published announcement must have a future expiry date.",
    });
  }

  return res.json({
    message: "Announcement updated successfully.",
    announcement: result.announcement,
  });
});

// HR deactivates an announcement.
export const deactivateAnnouncement = wrap(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      message: "Invalid announcement ID.",
    });
  }

  const announcement = await deactivateAnnouncementService(
    id,
    req.user._id
  );

  if (!announcement) {
    return res.status(404).json({
      message: "Announcement not found.",
    });
  }

  return res.json({
    message: "Announcement deactivated successfully.",
    announcement,
  });
});

// Dashboard: live announcements only, for every role (including HR).
export const listPublishedAnnouncements = wrap(async (req, res) => {
  const announcements = await listPublishedAnnouncementsService();

  return res.json({ announcements });
});
