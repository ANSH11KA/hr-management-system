// Announcement rules. Pure (no database).
//
// Types: Company, HR, Department, Business unit, Location. A Department,
// Business unit or Location announcement must name at least one of those in
// its audience; Company and HR announcements may go to everyone or be
// narrowed. Audience matching: shared/utils/audience.js.
//
// Life cycle: Draft -> Published -> Archived. A published announcement is
// live from its publish date (none = at once) until its expiry date (none =
// until archived). Older "Inactive" ones show as Archived; older ones with
// no type count as HR announcements.

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const ANNOUNCEMENT_TYPES = Object.freeze(["Company", "HR", "Department", "Business unit", "Location"]);
export const ANNOUNCEMENT_STATUSES = Object.freeze(["Draft", "Published", "Archived"]);
export const LEGACY_ANNOUNCEMENT_STATUSES = Object.freeze(["Inactive"]);
export const ANNOUNCEMENT_PRIORITIES = Object.freeze(["Urgent", "High", "Normal"]);

const REQUIRED_LIST = { Department: ["departments", "department"], "Business unit": ["businessUnits", "business unit"], Location: ["locations", "location"] };

export const displayStatus = (status) => (status === "Inactive" ? "Archived" : status);

export const assertTypeAudience = (type, audience = {}) => {
  const required = REQUIRED_LIST[type];
  if (required && !(audience[required[0]] || []).length) throw fail(400, `A ${type} announcement needs at least one ${required[1]} in its audience.`);
};

// Live: published, its publish date reached and not yet expired.
export const isLive = (a, now = new Date()) =>
  displayStatus(a?.status) === "Published" &&
  (!a.publishAt || new Date(a.publishAt) <= now) &&
  (!a.expiresAt || new Date(a.expiresAt) > now);

// What HR sees: Draft, Scheduled, Live, Expired or Archived.
export const stateOf = (a, now = new Date()) => {
  const status = displayStatus(a?.status);
  if (status !== "Published") return status;
  if (a.expiresAt && new Date(a.expiresAt) <= now) return "Expired";
  if (a.publishAt && new Date(a.publishAt) > now) return "Scheduled";
  return "Live";
};

// The dates make sense: expiry after the publish date, and (when it is or
// will be published) in the future.
export const assertDates = ({ publishAt, expiresAt, status }, now = new Date()) => {
  if (publishAt && expiresAt && new Date(expiresAt) <= new Date(publishAt)) throw fail(400, "The expiry date must be after the publish date.");
  if (displayStatus(status) === "Published" && expiresAt && new Date(expiresAt) <= now) throw fail(400, "A published announcement must have a future expiry date.");
};

const TRANSITIONS = {
  publish: { from: ["Draft"], to: "Published", why: "Only a draft can be published." },
  archive: { from: ["Draft", "Published"], to: "Archived", why: "This announcement is already archived." },
};

export const assertTransition = (a, action) => {
  const rule = TRANSITIONS[action];
  if (!rule) throw fail(400, "Unknown announcement action.");
  if (!rule.from.includes(displayStatus(a.status))) throw fail(409, rule.why);
  return rule.to;
};

export const assertEditable = (a) => {
  if (displayStatus(a.status) === "Archived") throw fail(409, "An archived announcement can't be changed.");
};

// Important announcements are announced in the bell (and by email by
// preference) once they go live.
export const needsNotification = (a, now = new Date()) => Boolean(a.important) && !a.notifiedAt && isLive(a, now);

export const announcementView = (a, { manager = false, now = new Date() } = {}) => {
  const plain = typeof a?.toObject === "function" ? a.toObject() : { ...a };
  plain.status = displayStatus(plain.status);
  plain.type = plain.type || "HR";
  plain.important = Boolean(plain.important);
  plain.state = stateOf(plain, now);
  if (!manager) {
    delete plain.history;
    delete plain.createdBy;
    delete plain.updatedBy;
    delete plain.notifiedAt;
  }
  return plain;
};
