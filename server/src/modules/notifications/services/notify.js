// The one way modules send notifications.
//
//   notify(list)            in-app copies for each notification, then the
//                           other channels (email) for those that want it
//   notifyOnce(filter, doc) the same for a notification that must exist at
//                           most once (e.g. one late arrival per day)
//   notifyManyOnce(list)    many at most once each (recipient + dedupeKey),
//                           in a fixed number of queries (reminder jobs)
//
// Each item is a Notification document (models/Notification.js): recipient
// (a user, or null with recipientRole "hr" for the HR inbox), type, title,
// message, link and the record it is about. The category comes from the
// type (notificationCategories.js) unless given.
//
// In-app delivery is always on. Failures of other channels never undo or
// block the in-app copy; callers still catch errors as before.
import mongoose from "mongoose";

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

const isDuplicateOnly = (error) =>
  error?.writeErrors?.length
    ? error.writeErrors.every((w) => (w.code ?? w.err?.code) === 11000)
    : error?.code === 11000;

// Many notifications, each at most once per (recipient, dedupeKey), in a
// fixed number of queries whatever the length of the list: one find for
// those already stored, one insertMany for the rest, then the other
// channels once for all the new ones. A copy stored by someone else between
// the two (another run at the same moment) is skipped by the unique index
// one_per_dedupe_key. Every item needs recipient and dedupeKey. Returns the
// notifications stored now.
export const notifyManyOnce = async (list) => {
  const byKey = new Map();
  for (const item of (list || []).filter(Boolean)) {
    if (!item.recipient || !item.dedupeKey) throw new Error("notifyManyOnce needs a recipient and a dedupeKey on every item.");
    const key = `${item.recipient}|${item.dedupeKey}`;
    if (!byKey.has(key)) byKey.set(key, withCategory(item));
  }
  if (!byKey.size) return [];
  const items = [...byKey.values()];

  const existing = await Notification.find({
    recipient: { $in: [...new Set(items.map((item) => String(item.recipient)))] },
    dedupeKey: { $in: [...new Set(items.map((item) => item.dedupeKey))] },
  })
    .select("recipient dedupeKey")
    .lean();
  const stored = new Set(existing.map((n) => `${n.recipient}|${n.dedupeKey}`));
  const fresh = items.filter((item) => !stored.has(`${item.recipient}|${item.dedupeKey}`)).map((item) => ({ _id: new mongoose.Types.ObjectId(), ...item }));
  if (!fresh.length) return [];

  let created;
  try {
    created = await Notification.insertMany(fresh, { ordered: false });
  } catch (error) {
    if (!isDuplicateOnly(error)) throw error;
    // Some were stored meanwhile by someone else: keep only ours.
    created = await Notification.find({ _id: { $in: fresh.map((item) => item._id) } }).lean();
  }
  await deliverExternal(created || []);
  return created || [];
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
