// Dates for DSC cards (Signatories & DSC, My DSCs). Business timezone: IST.

export const EXPIRY_WARNING_DAYS = 30;

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// Days from today (IST) to a YYYY-MM-DD date, or null.
export const daysUntil = (date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  const utc = (value) => Date.UTC(...value.split("-").map((part, index) => Number(part) - (index === 1 ? 1 : 0)));
  return Math.round((utc(date) - utc(todayIst())) / 86400000);
};

// YYYY-MM-DD -> DD/MM/YYYY.
export const formatDate = (value) => {
  if (!value) return "—";
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
};

export const formatDateTime = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
    : "";
