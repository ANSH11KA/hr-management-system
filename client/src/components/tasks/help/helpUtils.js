export const HELP_STATUS_STYLES = {
  "Pending Helper": "bg-amber-100 text-amber-700",
  "Pending Manager": "bg-blue-100 text-blue-700",
  Approved: "bg-emerald-100 text-emerald-700",
  "Declined by Helper": "bg-rose-100 text-rose-700",
  "Rejected by Manager": "bg-rose-100 text-rose-700",
  Cancelled: "bg-slate-100 text-slate-600",
};

// How many of the 3 stages (Requested -> Teammate -> Manager) are done.
// null = request ended (declined / rejected / cancelled), so hide the stepper.
export const getStagesDone = (status) => {
  if (status === "Pending Helper") return 1;
  if (status === "Pending Manager") return 2;
  if (status === "Approved") return 3;
  return null;
};
