// Announcements (services/announcementService.js, rules: announcementRules.js).
// HR (announcement.manage) creates, edits, publishes and archives; everyone
// (announcement.read) reads the live ones meant for them and marks them read.
import { wrap } from "../../../shared/utils/wrap.js";
import { sendCsv } from "../../../shared/utils/csv.js";
import * as service from "../services/announcementService.js";

// Drafts, archived ones and the history: announcement.manage (HR by
// default), from the permissions the route set, not the role name.
const canManage = (req) => (req.permissions || []).includes("announcement.manage");

export const createAnnouncement = wrap(async (req, res) => {
  const announcement = await service.createAnnouncement(req.body, req.user);
  res.status(201).json({ message: "Announcement created successfully.", announcement });
});

// GET /announcements (HR: every announcement, with its state)
export const listAnnouncements = wrap(async (req, res) => {
  const announcements = await service.listAll();
  res.json({ announcements, total: announcements.length });
});

// GET /announcements/employee[?limit=n]: the viewer's live announcements
// (important first) with read / unread and the unread count. Used by the
// banner, the dashboard and My Announcements, HR included.
export const listPublishedAnnouncements = wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
  res.json(await service.listForViewer({ user: req.user, employee: req.employee, limit }));
});

export const getAnnouncement = wrap(async (req, res) => {
  res.json({ announcement: await service.getAnnouncement(req.params.id, { manager: canManage(req), employee: req.employee }) });
});

export const updateAnnouncement = wrap(async (req, res) => {
  const announcement = await service.updateAnnouncement(req.params.id, req.body, req.user);
  res.json({ message: "Announcement updated successfully.", announcement });
});

// POST /announcements/:id/publish
export const publishAnnouncement = wrap(async (req, res) => {
  const announcement = await service.publishAnnouncement(req.params.id, req.user);
  res.json({ message: "Announcement published.", announcement });
});

// PATCH /announcements/:id/archive { reason } (and the older /deactivate)
export const archiveAnnouncement = wrap(async (req, res) => {
  const announcement = await service.archiveAnnouncement(req.params.id, req.body, req.user);
  res.json({ message: "Announcement archived.", announcement });
});

// POST /announcements/:id/read: the viewer has read it.
export const markAnnouncementRead = wrap(async (req, res) => {
  const out = await service.markRead(req.params.id, { user: req.user, employee: req.employee });
  res.status(out.created ? 201 : 200).json({ message: "Marked as read.", ...out });
});

// GET /announcements/:id/reads[?format=csv] (HR): who in the audience has
// and hasn't read it.
export const announcementReads = wrap(async (req, res) => {
  const report = await service.readReport(req.params.id);
  if (req.query.format === "csv") return sendCsv(res, "announcement-reads.csv", service.readCsv(report));
  res.json(report);
});
