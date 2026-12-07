// Date helpers for attendance regularisation (IST).

const TZ = "Asia/Kolkata";

// Same as the server's REGULARISATION_WINDOW_DAYS
// (attendance/services/regularisationRules.js).
export const REGULARISATION_WINDOW_DAYS = 30;

// Same as the server's MANUAL_ENTRY_WINDOW_DAYS (HR enters a day).
export const MANUAL_ENTRY_WINDOW_DAYS = 90;

export const istDate = (value = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);

// IST "HH:MM" of a timestamp, "" when there is none.
export const istTime = (value) =>
  value
    ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value))
    : "";

// "YYYY-MM-DD" -> "09 Dec 2026".
export const fmtDate = (value) => {
  const [y, m, d] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
};

const daysAgo = (date) =>
  Math.round((Date.parse(`${istDate()}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000);

// A past day inside the window.
export const canRegularise = (date) => {
  const ago = daysAgo(date);
  return ago >= 1 && ago <= REGULARISATION_WINDOW_DAYS;
};
