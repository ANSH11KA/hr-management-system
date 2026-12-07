export const HELP_STATUS_STYLES = {
  "Pending Helper": "bg-amber-100 text-amber-700",
  "Pending Manager": "bg-blue-100 text-blue-700",
  Approved: "bg-emerald-100 text-emerald-700",
  "In Progress": "bg-indigo-100 text-indigo-700",
  Completed: "bg-emerald-600 text-white",
  "Declined by Helper": "bg-rose-100 text-rose-700",
  "Rejected by Manager": "bg-rose-100 text-rose-700",
  Cancelled: "bg-slate-100 text-slate-600",
  Revoked: "bg-slate-200 text-slate-700",
};

export const ENDED_STATUSES = ["Declined by Helper", "Rejected by Manager", "Cancelled", "Revoked"];

// The steps a request goes through; the review step only when needed
// (older requests were all reviewed).
export const helpStages = (request) =>
  request.reviewRequired === false ? ["Requested", "Helper", "Working", "Completed"] : ["Requested", "Helper", "Review", "Working", "Completed"];

// How many stages are done. null = ended early (declined, rejected,
// cancelled, revoked): the stepper is hidden.
export const getStagesDone = (request) => {
  const review = request.reviewRequired !== false;
  switch (request.status) {
    case "Pending Helper":
      return 1;
    case "Pending Manager":
      return 2;
    case "Approved":
    case "In Progress":
      return review ? 3 : 2;
    case "Completed":
      return review ? 5 : 4;
    default:
      return null;
  }
};

export const HISTORY_LABELS = {
  created: "Asked for help",
  accepted: "Helper accepted",
  declined: "Helper declined",
  approved: "Approved",
  rejected: "Not approved",
  started: "Helper started",
  progress: "Progress update",
  completed: "Completed",
  cancelled: "Cancelled",
  revoked: "Revoked",
};

export const needsAction = (request) => request.canHelperRespond || request.canManagerRespond;
