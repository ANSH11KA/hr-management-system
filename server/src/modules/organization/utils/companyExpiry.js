import { EXPIRY_REMINDER_DAYS, EXPIRY_WARNING_DAYS } from "./companyProfileConstants.js";

// Expiry helpers for DSCs, registrations and documents. Pure; dates are
// "YYYY-MM-DD" strings in the business timezone (pass today from todayStr()).

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const toUtc = (value) => {
  const [y, m, d] = value.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

// Whole days from `today` to `date` (negative once it has passed), or null.
export const daysUntil = (date, today) =>
  DATE.test(date || "") && DATE.test(today || "") ? Math.round((toUtc(date) - toUtc(today)) / 86400000) : null;

// "expired" | "expiring" (within 30 days) | "valid" | null (no date).
export const expiryState = (date, today, warningDays = EXPIRY_WARNING_DAYS) => {
  const days = daysUntil(date, today);
  if (days === null) return null;
  if (days < 0) return "expired";
  if (days <= warningDays) return "expiring";
  return "valid";
};

export const formatDisplayDate = (value) => {
  if (!DATE.test(value || "")) return "";
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
};

// Status shown for a document: Expired / Expiring override the review
// status (spec §4/08: Pending, Verified, Rejected, Expired, Expiring).
export const documentDisplayStatus = (document, today) => {
  if (document.status === "rejected") return "rejected";
  const state = expiryState(document.expiresOn, today);
  if (state === "expired" || state === "expiring") return state;
  return document.status || "pending";
};

// The reminder threshold (30, 15 or 7) that is due for an item, or null.
// A threshold is due once daysLeft has reached it and it has not been sent;
// the smallest reached threshold wins, so a job that missed a few days sends
// one reminder instead of several. Nothing is sent after the expiry date.
export const dueReminderThreshold = (daysLeft, sentThresholds = [], thresholds = EXPIRY_REMINDER_DAYS) => {
  if (daysLeft === null || daysLeft === undefined || daysLeft < 0) return null;
  const reached = thresholds.filter((threshold) => daysLeft <= threshold).sort((a, b) => a - b);
  if (reached.length === 0) return null;
  const smallest = reached[0];
  // Already sent this one, or a smaller one (sent later in time).
  if (sentThresholds.some((sent) => sent <= smallest)) return null;
  return smallest;
};
