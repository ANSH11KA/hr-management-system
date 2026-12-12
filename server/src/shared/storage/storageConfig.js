// Where uploaded files are kept, and how much space they may take.
//
//   FILE_STORAGE             "database" (GridFS in the app's own MongoDB) or
//                            "local" (server/private_uploads). Default:
//                            database in production, local everywhere else.
//   FILE_STORAGE_BUDGET_MB   the most all files together may take, in MB.
//                            Default 250. New uploads are refused once it is
//                            reached, so files can never fill the database.
//
// Read on every call (cheap), so tests can change process.env.

export const STORAGE_DRIVERS = Object.freeze(["local", "database"]);
export const DEFAULT_BUDGET_MB = 250;
export const MAX_BUDGET_MB = 1024 * 1024; // 1 TB: only a sanity cap
export const WARN_PERCENT = 70;

const isProduction = (env) => env.HRMS_TARGET === "production" || env.NODE_ENV === "production";

export const storageDriver = (env = process.env) => {
  const raw = String(env.FILE_STORAGE ?? "").trim().toLowerCase();
  if (!raw) return isProduction(env) ? "database" : "local";
  if (!STORAGE_DRIVERS.includes(raw)) {
    throw new Error(`FILE_STORAGE must be "local" or "database", not "${env.FILE_STORAGE}".`);
  }
  return raw;
};

export const storageBudgetBytes = (env = process.env) => {
  const raw = String(env.FILE_STORAGE_BUDGET_MB ?? "").trim();
  if (!raw) return DEFAULT_BUDGET_MB * 1024 * 1024;
  const mb = Number(raw);
  if (!Number.isFinite(mb) || mb <= 0 || mb > MAX_BUDGET_MB) {
    throw new Error(`FILE_STORAGE_BUDGET_MB must be a number of megabytes above 0, not "${raw}".`);
  }
  return Math.floor(mb * 1024 * 1024);
};

// Problems with the two settings, for the startup check (empty when fine).
export const storageConfigProblems = (env = process.env) => {
  const problems = [];
  for (const read of [storageDriver, storageBudgetBytes]) {
    try {
      read(env);
    } catch (error) {
      problems.push(error.message);
    }
  }
  return problems;
};

export const usageLevel = (usedBytes, budgetBytes) => {
  if (usedBytes >= budgetBytes) return "full";
  if (usedBytes * 100 >= budgetBytes * WARN_PERCENT) return "warn";
  return "ok";
};

const mbValue = (bytes) => {
  const value = bytes / (1024 * 1024);
  return value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
};
// "0 KB", "350 KB", "4.2 MB", "175 MB".
export const formatSize = (bytes) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${mbValue(bytes)} MB`);

export const usageSummary = (usedBytes, budgetBytes) => ({
  usedBytes,
  budgetBytes,
  percent: budgetBytes ? Math.min(100, Math.round((usedBytes / budgetBytes) * 1000) / 10) : 100,
  level: usageLevel(usedBytes, budgetBytes),
  text: `${formatSize(usedBytes)} of ${formatSize(budgetBytes)} used`,
});

const REMEDY = "Nothing was uploaded. Ask HR to remove files that are no longer needed, or to raise the storage limit.";
// Full: nothing more fits. Otherwise: this file doesn't fit in what is left.
export const storageFullMessage = (usedBytes, budgetBytes) =>
  usedBytes >= budgetBytes
    ? `File storage is full (${formatSize(usedBytes)} of ${formatSize(budgetBytes)} used). ${REMEDY}`
    : `There isn't enough file storage left for this file (${formatSize(usedBytes)} of ${formatSize(budgetBytes)} used). ${REMEDY}`;
