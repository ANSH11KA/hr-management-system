// Celebrations (birthdays, work anniversaries) for the dashboard card, the
// Celebrations page and the calendar; the person's own "hide my birthday"
// switch; photos of the people shown; and wishes. Rules and the privacy
// promise: celebrationRules.js.
import path from "node:path";
import fs from "node:fs";

import Employee from "../../employees/models/Employee.js";
import Award from "../models/Award.js";
import CelebrationWish from "../models/CelebrationWish.js";
import { employeeName } from "../../employees/services/audienceEmployees.js";
import { PRIVATE_UPLOAD_DIR } from "../../employees/utils/employeeFileUtils.js";
import { notify } from "../../notifications/services/notify.js";
import { todayStr } from "../../../shared/utils/time.js";
import { badRequest, bool, dateStr, objectId, oneOf } from "../../../shared/validation/inputs.js";
import { MAX_RANGE_DAYS, addDays, celebrationsBetween, daysBetween } from "./celebrationRules.js";

export const ACTIVE_STATUSES = ["active", "probation"];
export const UPCOMING_DAYS = 7;
export const WISH_KINDS = ["birthday", "anniversary"];

const httpError = (status, message) => Object.assign(new Error(message), { status });

// from/to (YYYY-MM-DD, optional): default today and the next 7 days.
export const parseRange = (query = {}, today = todayStr()) => {
  const from = dateStr(query.from, { label: "From" }) || today;
  const to = dateStr(query.to, { label: "To" }) || addDays(from, UPCOMING_DAYS);
  if (to < from) throw badRequest("To must be on or after From.");
  if (daysBetween(from, to) > MAX_RANGE_DAYS) throw badRequest(`Ask for at most ${MAX_RANGE_DAYS} days at a time.`);
  return { from, to };
};

const PROJECTION = "personal.firstName personal.lastName personal.dateOfBirth personal.hideBirthday joiningDate designation department employeeId profilePicture.filename company user";

// What celebrationsBetween needs; only its output leaves this module.
const forRules = (e) => ({
  _id: e._id,
  name: employeeName(e),
  designation: e.designation,
  department: e.department,
  dateOfBirth: e.personal?.dateOfBirth || null,
  joiningDate: e.joiningDate || null,
  hideBirthday: Boolean(e.personal?.hideBirthday),
  hasPhoto: Boolean(e.profilePicture?.filename),
  company: e.company?.name || "",
});

export const listCelebrations = async ({ query, employee, user = null, today = todayStr() }) => {
  const { from, to } = parseRange(query, today);
  const rows = await Employee.find({ employmentStatus: { $in: ACTIVE_STATUSES } })
    .select(PROJECTION)
    .populate("company", "name")
    .populate("user", "name")
    .lean();
  const items = celebrationsBetween({ employees: rows.map(forRules), from, to, selfId: employee?._id });
  // Today's wishes the signed-in person has already sent.
  if (user && items.some((i) => i.date === today)) {
    const sent = new Set((await CelebrationWish.find({ from: user._id, date: today }).select("to kind").lean()).map((w) => `${w.to}|${w.kind}`));
    for (const item of items) if (item.date === today && sent.has(`${item.employee._id}|${item.kind}`)) item.wished = true;
  }
  const me = employee
    ? { hideBirthday: Boolean(employee.personal?.hideBirthday), hasBirthday: Boolean(employee.personal?.dateOfBirth) }
    : null;
  return { from, to, today, items, me };
};

export const setMyBirthdayVisibility = async ({ employee, body = {} }) => {
  const hideBirthday = bool(body.hideBirthday, { label: "Hide my birthday" });
  if (hideBirthday === undefined) throw badRequest("Hide my birthday is required.");
  await Employee.updateOne({ _id: employee._id }, { $set: { "personal.hideBirthday": hideBirthday } });
  return { hideBirthday };
};

// One active employee and what they celebrate in a range, as the viewer
// would see it (a hidden birthday only for themselves).
const oneCelebrating = async (employeeId, { from, to, viewer }) => {
  const row = await Employee.findOne({ _id: employeeId, employmentStatus: { $in: ACTIVE_STATUSES } })
    .select(`${PROJECTION} profilePicture.mimeType`)
    .populate("company", "name")
    .populate("user", "name")
    .lean();
  if (!row) return { row: null, items: [] };
  return { row, items: celebrationsBetween({ employees: [forRules(row)], from, to, selfId: viewer?._id }) };
};

// The profile photo of a person the Celebrations page shows: celebrating
// today or in the next 7 days (a hidden birthday only to its owner), or
// holding an award; and your own. Anyone else: 404, the same as no photo,
// so nothing is learned. Returns { file, mimeType }; the path never leaves
// the server.
export const photoFor = async ({ employeeId, viewer, today = todayStr() }) => {
  const id = objectId(employeeId, { label: "Employee", required: true });
  const { row, items } = await oneCelebrating(id, { from: today, to: addDays(today, UPCOMING_DAYS), viewer });
  const notFound = () => httpError(404, "Photo not found.");
  if (!row?.profilePicture?.filename) throw notFound();
  const own = viewer && String(viewer._id) === String(row._id);
  if (!own && !items.length && !(await Award.exists({ employee: row._id, status: "active" }))) throw notFound();
  const file = path.resolve(PRIVATE_UPLOAD_DIR, path.basename(row.profilePicture.filename));
  if (!file.startsWith(PRIVATE_UPLOAD_DIR + path.sep)) throw notFound();
  try {
    await fs.promises.access(file, fs.constants.R_OK);
  } catch {
    throw notFound();
  }
  return { file, mimeType: row.profilePicture.mimeType || "application/octet-stream" };
};

// POST /celebrations/wishes { employeeId, kind }: a bell notification to a
// person celebrating today, naming the sender. No free text. Once per
// sender, per person, per day; never to yourself.
export const sendWish = async ({ body = {}, user, employee = null, today = todayStr() }) => {
  const id = objectId(body.employeeId, { label: "Employee", required: true });
  const kind = oneOf(body.kind, WISH_KINDS, { label: "Kind" });
  if (!kind) throw badRequest("Kind is required.");
  if (employee && String(employee._id) === String(id)) throw badRequest("You can't send wishes to yourself.");
  const { row, items } = await oneCelebrating(id, { from: today, to: today, viewer: null });
  const recipient = row?.user?._id || row?.user || null;
  if (recipient && String(recipient) === String(user._id)) throw badRequest("You can't send wishes to yourself.");
  const item = items.find((i) => i.kind === kind);
  if (!row || !item) throw httpError(409, kind === "birthday" ? "There is no birthday to celebrate for this person today." : "There is no work anniversary to celebrate for this person today.");
  if (!recipient) throw httpError(409, "This person has no account to receive wishes.");
  let wish;
  try {
    wish = await CelebrationWish.create({ from: user._id, to: row._id, kind, date: today });
  } catch (error) {
    if (error?.code === 11000) throw httpError(409, "You have already sent your wishes to this person today.");
    throw error;
  }
  const sender = user.name || "A colleague";
  const company = item.company ? ` with ${item.company}` : "";
  const years = `${item.years} year${item.years === 1 ? "" : "s"}`;
  // The bell notification is the wish: if it fails, the record goes too,
  // so the sender can try again.
  await notify([
    {
      recipientRole: "user",
      recipient,
      type: "CELEBRATION_WISH",
      title: kind === "birthday" ? `Birthday wishes from ${sender}` : `Congratulations from ${sender}`,
      message: kind === "birthday" ? `${sender} wishes you a happy birthday.` : `${sender} congratulates you on ${years}${company}.`,
      link: "/celebrations",
    },
  ]).catch(async (error) => {
    await CelebrationWish.deleteOne({ _id: wish._id });
    throw error;
  });
  return { sent: true, kind, employeeId: String(row._id) };
};
