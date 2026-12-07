// Notification preferences per user and category (email on or off).
import NotificationPreference from "../models/NotificationPreference.js";
import { NOTIFICATION_CATEGORIES, categoryInfo, CATEGORY_KEYS, wantsEmail } from "./notificationCategories.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// The settings as shown: every category with its effective email choice.
// Pure.
export const preferenceView = (categories = {}) =>
  NOTIFICATION_CATEGORIES.map((c) => ({
    key: c.key,
    label: c.label,
    inApp: true,
    email: wantsEmail(c.key, categories),
    emailLocked: c.emailLocked,
  }));

// Validates { [category]: { email: boolean } } and returns only real
// changes against the saved settings. Pure.
//   400 for an unknown category, a non-boolean or a locked category.
export const preferenceChanges = (sent, saved = {}) => {
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) throw fail(400, "Send categories as { category: { email: true|false } }.");
  const changes = {};
  for (const [key, value] of Object.entries(sent)) {
    if (!CATEGORY_KEYS.includes(key)) throw fail(400, `Unknown notification category: ${key}.`);
    if (typeof value?.email !== "boolean") throw fail(400, `Email for ${key} must be true or false.`);
    const info = categoryInfo(key);
    if (info.emailLocked && value.email === false) throw fail(400, `${info.label} emails can't be switched off.`);
    if (wantsEmail(key, saved) !== value.email) changes[key] = { email: value.email };
  }
  return changes;
};

export const getPreferences = async (userId) => {
  const doc = await NotificationPreference.findOne({ user: userId }).select("categories").lean();
  return preferenceView(doc?.categories || {});
};

export const savePreferences = async (userId, sent) => {
  const doc = await NotificationPreference.findOne({ user: userId }).select("categories").lean();
  const saved = doc?.categories || {};
  const changes = preferenceChanges(sent, saved);
  if (Object.keys(changes).length) {
    const set = Object.fromEntries(Object.entries(changes).map(([key, value]) => [`categories.${key}`, value]));
    await NotificationPreference.updateOne(
      { user: userId },
      { $set: set, $push: { history: { at: new Date(), by: userId, changes } }, $setOnInsert: { user: userId } },
      { upsert: true }
    );
  }
  return { changed: Object.keys(changes), preferences: preferenceView({ ...saved, ...changes }) };
};

// For the email channel: Map(userId -> categories).
export const preferencesFor = async (userIds = []) => {
  const docs = await NotificationPreference.find({ user: { $in: userIds } }).select("user categories").lean();
  return new Map(docs.map((d) => [String(d.user), d.categories || {}]));
};
