// Celebrations and awards: formatting, no API (tested in
// celebrationFormat.test.js).

const pad = (n) => String(n).padStart(2, "0");
const utc = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const addDays = (date, days) => {
  const t = utc(date);
  t.setUTCDate(t.getUTCDate() + days);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

// "Today", "Tomorrow" or "Mon, 15 Dec" (never a year: a birthday's year
// isn't known here and isn't shown).
export const dayLabel = (date, today) => {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return utc(date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
};

// Who sees the photo (GET /celebrations/photo), said plainly on Profile
// beside the birthday switch.
export const PHOTO_NOTE =
  "Your photo is shown to colleagues on the Celebrations page when you have a birthday, a work anniversary or an award. Hiding your birthday also hides your photo for it.";

export const yearsText = (years) => `${years} year${years === 1 ? "" : "s"}`;

const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86400000);

// "15 Dec" (a birthday: day and month only, never a year).
export const dayMonth = (date) => utc(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

// "Tue, 15 Dec".
export const weekdayDate = (date) => utc(date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// "Tomorrow" or "In 3 days" (Coming up).
export const inDaysLabel = (date, today) => {
  const n = daysBetween(today, date);
  return n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`;
};

// "12 Dec 2026" for an award's date given (awards carry years; birthdays never).
export const givenOn = (value) =>
  value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "";

// "Designation · Department", either part optional.
export const roleLine = (employee = {}) => [employee.designation, employee.department].filter(Boolean).join(" · ");

// A light tint for initials, picked from the name so it stays the same.
// Text on every tint is ink (#171b26): contrast above 13:1.
export const AVATAR_TINTS = Object.freeze(["#e8f0fe", "#fce4ec", "#eae6fb", "#e3f4ea", "#fff3dc", "#e6f4f6"]);
export const tintFor = (name = "") => AVATAR_TINTS[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % AVATAR_TINTS.length];

export const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";

export const AWARD_TYPES = [
  ["week", "Employee of the Week"],
  ["month", "Employee of the Month"],
  ["year", "Employee of the Year"],
];
export const awardTypeLabel = (type) => AWARD_TYPES.find(([key]) => key === type)?.[1] || "Award";
export const REASON_MAX = 300;
export const REASON_MIN = 5;
