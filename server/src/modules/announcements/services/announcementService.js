
import Announcement from "../models/Announcement.js";

// Validate and normalize announcement fields.
export const validateAnnouncementData = (body, isUpdate = false) => {
  const errors = {};
  const data = {};

  if (!isUpdate || body.title !== undefined) {
    if (
      typeof body.title !== "string" ||
      !body.title.trim()
    ) {
      errors.title = "Announcement title is required.";
    } else if (body.title.trim().length > 150) {
      errors.title = "Title cannot exceed 150 characters.";
    } else {
      data.title = body.title.trim();
    }
  }

  if (!isUpdate || body.description !== undefined) {
    if (
      typeof body.description !== "string" ||
      !body.description.trim()
    ) {
      errors.description = "Announcement description is required.";
    } else {
      data.description = body.description.trim();
    }
  }

  if (body.priority !== undefined || !isUpdate) {
    const priority = body.priority || "Normal";

    if (!["Urgent", "High", "Normal"].includes(priority)) {
      errors.priority = "Invalid announcement priority.";
    } else {
      data.priority = priority;
    }
  }

  if (body.status !== undefined || !isUpdate) {
    const status = body.status || "Draft";

    if (!["Draft", "Published", "Inactive"].includes(status)) {
      errors.status = "Invalid announcement status.";
    } else {
      data.status = status;
    }
  }

  if (body.expiresAt !== undefined || !isUpdate) {
    if (
      body.expiresAt === null ||
      body.expiresAt === ""
    ) {
      data.expiresAt = null;
    } else {
      const expiry = new Date(body.expiresAt);

      if (Number.isNaN(expiry.getTime())) {
        errors.expiresAt = "Invalid expiry date.";
      } else {
        data.expiresAt = expiry;
      }
    }
  }

  return { data, errors };
};

// Create announcement.
export const createAnnouncement = async (data, userId) => {
  return Announcement.create({
    ...data,
    publishedAt:
      data.status === "Published" ? new Date() : null,
    createdBy: userId,
  });
};

// List announcements based on user role.
export const listAnnouncements = async (isAdmin) => {
  const filter = {};

  if (!isAdmin) {
    filter.status = "Published";
    filter.$or = [
      { expiresAt: null },
      { expiresAt: { $gt: new Date() } },
    ];
  }

  const announcements = await Announcement.find(filter)
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email")
    .sort({
      publishedAt: -1,
      createdAt: -1,
    })
    .limit(200)
    .lean();

  return announcements;
};

// Get one announcement.
export const getAnnouncement = async (id, isAdmin) => {
  const filter = { _id: id };

  if (!isAdmin) {
    filter.status = "Published";
    filter.$or = [
      { expiresAt: null },
      { expiresAt: { $gt: new Date() } },
    ];
  }

  return Announcement.findOne(filter)
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email");
};

// Update announcement.
export const updateAnnouncement = async (
  id,
  data,
  userId
) => {
  const announcement = await Announcement.findById(id);

  if (!announcement) {
    return { notFound: true };
  }

  if (
    data.expiresAt &&
    data.expiresAt <= new Date() &&
    (data.status || announcement.status) === "Published"
  ) {
    return { invalidExpiry: true };
  }

  const wasPublished = announcement.status === "Published";

  Object.assign(announcement, data);

  if (
    data.status === "Published" &&
    !wasPublished
  ) {
    announcement.publishedAt = new Date();
  }

  if (data.status === "Draft") {
    announcement.publishedAt = null;
  }

  announcement.updatedBy = userId;

  await announcement.save();

  return { announcement };
};

// Deactivate announcement.
export const deactivateAnnouncement = async (id, userId) => {
  const announcement = await Announcement.findById(id);

  if (!announcement) {
    return null;
  }

  announcement.status = "Inactive";
  announcement.updatedBy = userId;

  await announcement.save();

  return announcement;
};

// Dashboard: list live announcements.
export const listPublishedAnnouncements = async () => {
  const now = new Date();

  return Announcement.find({
    status: "Published",
    $or: [
      { expiresAt: null },
      { expiresAt: { $gt: now } },
    ],
  })
    .select("-createdBy -updatedBy")
    .sort({ publishedAt: -1, createdAt: -1 })
    .limit(20)
    .lean();
};
