// =====================================
// CONSTANTS
// =====================================

export const PRIORITIES = ["Low", "Medium", "High", "Urgent"];

export const STATUSES = ["Pending", "In Progress", "Completed", "On Hold"];

export const priorityStyles = {
  Low: "bg-slate-100 text-slate-700",
  Medium: "bg-blue-100 text-blue-700",
  High: "bg-orange-100 text-orange-700",
  Urgent: "bg-red-100 text-red-700",
};

export const statusStyles = {
  Pending: "bg-amber-100 text-amber-700",
  "In Progress": "bg-blue-100 text-blue-700",
  Completed: "bg-emerald-100 text-emerald-700",
  "On Hold": "bg-slate-100 text-slate-700",
};

// =====================================
// HELPER FUNCTIONS
// =====================================

export const getErrorMessage = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Something went wrong. Please try again.";

export const getEmployeeName = (employee) => {
  if (!employee) return "Unknown Employee";

  if (typeof employee === "string") return employee;

  return (
    employee.user?.name ||
    employee.user?.fullName ||
    employee.name ||
    employee.fullName ||
    employee.employeeName ||
    "Employee"
  );
};

export const getUserName = (user) => {
  if (!user) return "Unknown";

  if (typeof user === "string") return user;

  return user.name || user.fullName || user.email || "User";
};

export const formatDate = (date) => {
  if (!date) return "Not specified";

  return new Date(date).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

// The IST calendar date (YYYY-MM-DD) of a date or timestamp.
export const istDate = (value = new Date()) =>
  new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// As on the server: due before today (IST) and not completed.
export const isOverdue = (task) => {
  if (!task?.dueDate || task.status === "Completed") return false;
  return istDate(task.dueDate) < istDate();
};

export const formatDateTime = (date) => {
  if (!date) return "Not specified";

  return new Date(date).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};
