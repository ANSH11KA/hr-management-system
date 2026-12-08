// The one way modules send notifications.
//
//   notify(list)            in-app copies for each notification, then the
//                           other channels (email) for those that want it
//   notifyOnce(filter, doc) the same for a notification that must exist at
//                           most once (e.g. one late arrival per day)
//
// Each item is a Notification document (models/Notification.js): recipient
// (a user, or null with recipientRole "hr" for the HR inbox), type, title,
// message, link and the record it is about. The category comes from the
// type (notificationCategories.js) unless given.
//
// In-app delivery is always on. Failures of other channels never undo or
// block the in-app copy; callers still catch errors as before.
import Notification from "../models/Notification.js";
import { categoryOf } from "./notificationCategories.js";
import { logger } from "../../../shared/utils/logger.js";

// Other channels, called with the stored notifications. Replaced by the
// email channel (emailChannel.js) at start-up and by tests.
export const channels = { external: [] };

export const registerChannel = (send) => {
  if (!channels.external.includes(send)) channels.external.push(send);
};

const withCategory = (item) => ({ ...item, category: item.category || categoryOf(item.type) });

const deliverExternal = async (stored) => {
  for (const send of channels.external) {
    try {
      await send(stored);
    } catch (error) {
      logger.error("Notification channel failed", { error: error });
    }
  }
};

// options.ordered: false keeps inserting after a duplicate (insertMany).
export const notify = async (list, { ordered = true } = {}) => {
  const items = (list || []).filter(Boolean).map(withCategory);
  if (!items.length) return [];
  const stored = await Notification.insertMany(items, ordered ? undefined : { ordered: false });
  await deliverExternal(stored || []);
  return stored || [];
};

// Upserts by filter: inserted (and sent to other channels) only the first
// time. Returns { notification, created }.
export const notifyOnce = async (filter, doc) => {
  const item = withCategory(doc);
  const result = await Notification.findOneAndUpdate(filter, { $setOnInsert: item }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true, includeResultMetadata: true });
  const notification = result?.value ?? null;
  const created = result?.lastErrorObject?.updatedExisting === false;
  if (created && notification) await deliverExternal([notification]);
  return { notification, created };
};
