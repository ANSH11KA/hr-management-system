// Announcements: drafts, publishing (now or from a date), expiry, audience,
// importance, read / unread per user, history. Rules: announcementRules.js.
import Announcement from "../models/Announcement.js";
import AnnouncementRead from "../models/AnnouncementRead.js";
import { audienceEmployees, employeeName } from "../../employees/services/audienceEmployees.js";
import { notify } from "../../notifications/services/notify.js";
import { audienceIncludes, parseAudience } from "../../../shared/utils/audience.js";
import { toCsv } from "../../../shared/utils/csv.js";
import { bool, objectId, oneOf, text } from "../../../shared/validation/inputs.js";
import {
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_TYPES,
  announcementView,
  assertDates,
  assertEditable,
  assertTransition,
  assertTypeAudience,
  displayStatus,
  isLive,
  needsNotification,
} from "./announcementRules.js";
import { logger } from "../../../shared/utils/logger.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// --------------------------------------------------
// Input
// --------------------------------------------------

// A date-time, or a YYYY-MM-DD day in IST: the start of that day, or (for an
// expiry) its end. "" / null clears it.
export const parseWhen = (value, { label, endOfDay = false }) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" && !(value instanceof Date)) throw fail(400, `${label} isn't a valid date.`);
  const date =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+05:30`)
      : new Date(value);
  if (Number.isNaN(date.getTime())) throw fail(400, `${label} isn't a valid date.`);
  return date;
};

export const parseAnnouncementInput = (body = {}, { creating = false } = {}) => {
  const out = {};
  const title = text(body.title, { label: "Title", max: 150, required: creating });
  if (title !== undefined) out.title = title;
  const description = text(body.description, { label: "Description", max: 10000, required: creating });
  if (description !== undefined) out.description = description;
  const type = oneOf(body.type ?? (creating ? "HR" : undefined), ANNOUNCEMENT_TYPES, { label: "Type" });
  if (type !== undefined) out.type = type;
  const priority = oneOf(body.priority ?? (creating ? "Normal" : undefined), ANNOUNCEMENT_PRIORITIES, { label: "Priority" });
  if (priority !== undefined) out.priority = priority;
  const important = bool(body.important, { label: "Important" });
  if (important !== undefined) out.important = important;
  const audience = parseAudience(body.audience);
  if (audience !== undefined) out.audience = audience;
  const publishAt = parseWhen(body.publishAt, { label: "Publish date" });
  if (publishAt !== undefined) out.publishAt = publishAt;
  const expiresAt = parseWhen(body.expiresAt, { label: "Expiry date", endOfDay: true });
  if (expiresAt !== undefined) out.expiresAt = expiresAt;
  return out;
};

const entry = (user, action, fromStatus, toStatus, note = "") => ({ action, fromStatus, toStatus, by: user?._id || null, at: new Date(), note });

const plainAudience = (a = {}) => ({
  companies: (a.companies || []).map(String),
  businessUnits: (a.businessUnits || []).map(String),
  departments: [...(a.departments || [])],
  locations: (a.locations || []).map(String),
});
const comparable = (doc, field, value) => {
  if (field === "audience") return JSON.stringify(plainAudience(value));
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value ?? null);
};
const changedFields = (doc, input) => Object.keys(input).filter((f) => comparable(doc, f, doc[f] ?? null) !== comparable(doc, f, input[f]));

const load = async (id) => {
  objectId(id, { label: "Announcement", required: true });
  const announcement = await Announcement.findById(id);
  if (!announcement) throw fail(404, "Announcement not found.");
  return announcement;
};

// --------------------------------------------------
// Notifications: important announcements, once, when they go live
// --------------------------------------------------

export const buildAnnouncementNotifications = (a, employees, { actorUserId = null } = {}) =>
  employees
    .filter((e) => e.user && e.user.isActive !== false && String(e.user._id ?? e.user) !== String(actorUserId ?? ""))
    .map((e) => ({
      recipientRole: "user",
      recipient: e.user._id ?? e.user,
      type: "ANNOUNCEMENT_IMPORTANT",
      title: "Important announcement",
      message: a.title,
      link: `/my-announcements?announcement=${a._id}`,
    }));

// Claims the announcement (notifiedAt) so it goes out once, then notifies.
// Returns how many were told.
export const announceIfDue = async (a, { actorUserId = null, now = new Date() } = {}) => {
  if (!needsNotification(a, now)) return 0;
  const claimed = await Announcement.findOneAndUpdate({ _id: a._id, notifiedAt: null }, { $set: { notifiedAt: now } }, { new: true }).lean();
  if (!claimed) return 0;
  const list = buildAnnouncementNotifications(claimed, await audienceEmployees(claimed.audience), { actorUserId });
  await notify(list);
  return list.length;
};

const announceQuietly = (a, user) =>
  announceIfDue(a, { actorUserId: user?._id }).catch((error) => logger.error("Announcement notification failed", { error: error }));

// --------------------------------------------------
// Actions (announcement.manage)
// --------------------------------------------------

const publishInPlace = (a, user, now = new Date()) => {
  const from = displayStatus(a.status);
  a.status = assertTransition(a, "publish");
  a.publishedAt = now;
  const note = a.publishAt && a.publishAt > now ? `Goes live ${a.publishAt.toISOString()}` : "";
  a.history.push(entry(user, "published", from, "Published", note));
};

const archiveInPlace = (a, user, reason = "") => {
  const from = displayStatus(a.status);
  a.status = assertTransition(a, "archive");
  a.archivedAt = new Date();
  a.history.push(entry(user, "archived", from, "Archived", reason));
};

// checkFuture: the expiry must still be ahead (when publishing or changing
// the dates; editing the text of an expired one is fine).
const checkAndSave = async (a, { checkFuture = true } = {}) => {
  assertTypeAudience(a.type || "HR", a.audience || {});
  assertDates({ publishAt: a.publishAt, expiresAt: a.expiresAt, status: checkFuture ? a.status : "Draft" });
  await a.save();
  return a;
};

export const createAnnouncement = async (body, user) => {
  const input = parseAnnouncementInput(body, { creating: true });
  const a = new Announcement({ ...input, status: "Draft", createdBy: user._id, history: [entry(user, "created", null, "Draft")] });
  if (body.status === "Published") publishInPlace(a, user);
  else if (body.status && body.status !== "Draft") throw fail(400, "A new announcement starts as Draft or Published.");
  await checkAndSave(a);
  announceQuietly(a, user);
  return a;
};

// Edits fields (not of an archived one). body.status (older client):
// Published publishes a draft; Archived / Inactive archives.
export const updateAnnouncement = async (id, body, user) => {
  const a = await load(id);
  const input = parseAnnouncementInput(body);
  const fields = changedFields(a, input);
  const status = body.status;
  const statusChange = status && displayStatus(status) !== displayStatus(a.status);
  if (!fields.length && !statusChange) throw fail(400, "No changes provided.");
  if (fields.length) {
    assertEditable(a);
    for (const field of fields) a[field] = input[field];
    a.history.push(entry(user, "edited", displayStatus(a.status), displayStatus(a.status), `Changed: ${fields.join(", ")}`));
  }
  if (statusChange) {
    if (status === "Published") publishInPlace(a, user);
    else if (["Archived", "Inactive"].includes(status)) archiveInPlace(a, user, text(body.reason, { label: "Reason", max: 1000 }) || "");
    else throw fail(409, "A published announcement can't go back to draft; archive it instead.");
  }
  a.updatedBy = user._id;
  await checkAndSave(a, { checkFuture: Boolean(statusChange) || fields.includes("expiresAt") || fields.includes("publishAt") });
  announceQuietly(a, user);
  return a;
};

export const publishAnnouncement = async (id, user) => {
  const a = await load(id);
  publishInPlace(a, user);
  a.updatedBy = user._id;
  await checkAndSave(a);
  announceQuietly(a, user);
  return a;
};

export const archiveAnnouncement = async (id, body, user) => {
  const a = await load(id);
  archiveInPlace(a, user, text(body?.reason, { label: "Reason", max: 1000 }) || "");
  a.updatedBy = user._id;
  await a.save();
  return a;
};

// --------------------------------------------------
// Reading
// --------------------------------------------------

export const visibleTo = (a, employee, now = new Date()) => isLive(a, now) && audienceIncludes(a.audience, employee);

// HR: every announcement.
export const listAll = async () => {
  const all = await Announcement.find({}).populate("createdBy", "name email").populate("updatedBy", "name email").sort({ publishedAt: -1, createdAt: -1 }).limit(500).lean();
  return all.map((a) => announcementView(a, { manager: true }));
};

// The viewer's live announcements, important first, with read / unread.
export const listForViewer = async ({ user, employee, limit = 50 }) => {
  const published = await Announcement.find({ status: "Published" }).sort({ publishedAt: -1, createdAt: -1 }).limit(500).lean();
  const now = new Date();
  const mine = published.filter((a) => visibleTo(a, employee, now));
  const reads = mine.length ? await AnnouncementRead.find({ user: user._id, announcement: { $in: mine.map((a) => a._id) } }).select("announcement readAt").lean() : [];
  const readAt = new Map(reads.map((r) => [String(r.announcement), r.readAt]));
  const list = mine
    .map((a) => ({ ...announcementView(a, { now }), read: readAt.has(String(a._id)), readAt: readAt.get(String(a._id)) || null }))
    .sort((x, y) => Number(y.important) - Number(x.important) || new Date(y.publishAt || y.publishedAt || 0) - new Date(x.publishAt || x.publishedAt || 0));
  return { announcements: list.slice(0, limit), unreadCount: list.filter((a) => !a.read).length };
};

export const getAnnouncement = async (id, { manager, employee }) => {
  const a = await load(id);
  if (!manager && !visibleTo(a, employee)) throw fail(404, "Announcement not found.");
  if (manager) await a.populate([{ path: "createdBy", select: "name email" }, { path: "updatedBy", select: "name email" }, { path: "history.by", select: "name" }]);
  return announcementView(a, { manager });
};

// The viewer read it (once; again keeps the first time).
export const markRead = async (id, { user, employee }) => {
  objectId(id, { label: "Announcement", required: true });
  const a = await Announcement.findById(id).lean();
  if (!a || !visibleTo(a, employee)) throw fail(404, "Announcement not found.");
  const now = new Date();
  const result = await AnnouncementRead.updateOne(
    { announcement: a._id, user: user._id },
    { $setOnInsert: { announcement: a._id, user: user._id, employee: employee?._id || null, readAt: now } },
    { upsert: true }
  );
  return { created: Boolean(result.upsertedCount) };
};

// HR: who in the audience has read it (pending first), with CSV.
export const readRows = (employees, reads) => {
  const byUser = new Map(reads.map((r) => [String(r.user), r.readAt]));
  return employees
    .map((e) => {
      const userId = String(e.user?._id ?? e.user ?? "");
      const readAt = byUser.get(userId) || null;
      return { employeeId: e._id, employeeCode: e.employeeId || "", name: employeeName(e), department: e.department || "", read: Boolean(readAt), readAt };
    })
    .sort((a, b) => Number(a.read) - Number(b.read) || a.name.localeCompare(b.name));
};

export const readReport = async (id) => {
  objectId(id, { label: "Announcement", required: true });
  const a = await Announcement.findById(id).lean();
  if (!a) throw fail(404, "Announcement not found.");
  const [employees, reads] = await Promise.all([audienceEmployees(a.audience), AnnouncementRead.find({ announcement: a._id }).select("user readAt").lean()]);
  const rows = readRows(employees, reads);
  const read = rows.filter((r) => r.read).length;
  return { announcement: { _id: a._id, title: a.title }, total: rows.length, read, unread: rows.length - read, rows };
};

const ymd = (date) => (date ? new Date(new Date(date).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) : "");
export const readCsv = (report) =>
  toCsv(["Employee ID", "Name", "Department", "Read", "Read on"], report.rows.map((r) => [r.employeeCode, r.name, r.department, r.read ? "Yes" : "No", ymd(r.readAt)]));

// For the reminder job (step 9): important announcements now live that
// haven't been announced (e.g. scheduled ones).
export const notifyDueAnnouncements = async ({ now = new Date() } = {}) => {
  const due = await Announcement.find({ status: "Published", important: true, notifiedAt: null }).lean();
  let notified = 0;
  for (const a of due) notified += await announceIfDue(a, { now });
  return { checked: due.length, notified };
};
