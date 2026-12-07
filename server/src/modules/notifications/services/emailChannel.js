// The email channel: after notify() stores the in-app copies, each
// recipient whose preference allows it gets an email (subject = title,
// body = message and a link). Registered once at start-up (app.js).
//
// Recipients: the notification's user, or for the HR inbox (recipient
// null) every active holder of notification.read. Inactive users and
// users without an email address get nothing.
//
// Payslip notifications are always emailed but say only that a payslip
// is available, with a link to sign in: no amounts, no attachment.
import User from "../../users/models/User.js";
import { findUsersWithPermission } from "../../users/services/permissionService.js";
import { categoryInfo, categoryOf } from "./notificationCategories.js";
import { createTransport } from "./emailTransport.js";
import { registerChannel } from "./notify.js";

// Where links point: the first CLIENT_URL origin.
export const appOrigin = (env = process.env) => String(env.CLIENT_URL || "http://localhost:5173").split(",")[0].trim().replace(/\/+$/, "");

// Whether a user wants email for a category. Pure.
//   prefs: { [category]: { email: boolean } } (missing = the default)
export const wantsEmail = (category, prefs = {}) => {
  const info = categoryInfo(category);
  if (info.emailLocked) return true;
  const set = prefs?.[category]?.email;
  return typeof set === "boolean" ? set : info.emailDefault;
};

// The email for one notification. Pure.
export const buildEmail = (notification, { origin }) => {
  const category = notification.category || categoryOf(notification.type);
  const url = `${origin}${notification.link || "/"}`;
  if (category === "payslip") {
    return {
      subject: "Your payslip is available",
      text: `Your payslip is available in the HRMS.\n\nSign in to view it: ${url}\n\nThis email has no amounts or attachments.`,
    };
  }
  return { subject: notification.title, text: `${notification.message}\n\nOpen in the HRMS: ${url}` };
};

// Lookups tests (and step 3's stored preferences) replace.
export const emailDeps = {
  transport: null,
  hrInboxUserIds: () => findUsersWithPermission("notification.read"),
  users: (ids) => User.find({ _id: { $in: ids }, isActive: { $ne: false } }).select("email name").lean(),
  // Map(userId -> prefs); empty means every category at its default.
  preferences: async () => new Map(),
};

const transport = () => {
  if (!emailDeps.transport) emailDeps.transport = createTransport();
  return emailDeps.transport;
};

export const sendEmails = async (stored = [], { origin = appOrigin() } = {}) => {
  if (!stored.length) return 0;
  const hrIds = stored.some((n) => !n.recipient) ? (await emailDeps.hrInboxUserIds()).map(String) : [];
  const recipientsOf = (n) => (n.recipient ? [String(n.recipient)] : hrIds);
  const ids = [...new Set(stored.flatMap(recipientsOf))];
  if (!ids.length) return 0;
  const [users, prefs] = await Promise.all([emailDeps.users(ids), emailDeps.preferences(ids)]);
  const userById = new Map(users.map((u) => [String(u._id), u]));

  let sent = 0;
  for (const n of stored) {
    const category = n.category || categoryOf(n.type);
    const email = buildEmail(n, { origin });
    for (const id of recipientsOf(n)) {
      const user = userById.get(id);
      if (!user?.email || !wantsEmail(category, prefs.get(id))) continue;
      try {
        await transport().send({ to: user.email, ...email });
        sent += 1;
      } catch (error) {
        console.error("Email notification failed:", error.message);
      }
    }
  }
  return sent;
};

export const registerEmailChannel = () => registerChannel(sendEmails);
