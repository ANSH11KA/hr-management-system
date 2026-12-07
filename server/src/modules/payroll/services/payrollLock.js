// Whether a company's payroll month is locked. The payroll run module
// installs the real check (runService.js); until a run exists, nothing is
// locked. Kept separate so attendance, leave and salary code can ask
// without importing the payroll run.
export const payrollLock = {
  isMonthLocked: async () => false,
};

export const monthOf = (date) => String(date).slice(0, 7);
