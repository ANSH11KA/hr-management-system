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

export const yearsText = (years) => `${years} year${years === 1 ? "" : "s"}`;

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
