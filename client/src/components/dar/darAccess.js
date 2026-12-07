// What the user can do with DARs, from their permissions (server:
// routes/index.js and daily-reports/services/darRules.js). The server
// checks every action again.

export const EDITABLE_STATUSES = ["Draft", "Revision Required"];
export const REVIEWABLE_STATUSES = ["Submitted", "Under Review"];
const ATTACHABLE_STATUSES = ["Draft", "Submitted", "Revision Required"];

export const darPermissions = (user) => {
  const codes = new Set(user?.permissions || []);
  const scope = codes.has("dar.org.read") ? "org" : codes.has("dar.team.read") ? "team" : "own";
  const hasProfile = user?.hasEmployeeProfile !== false;
  return {
    canWrite: codes.has("dar.create") && hasProfile,
    canEdit: codes.has("dar.update") && hasProfile,
    canReadOwn: codes.has("dar.own.read") && hasProfile,
    canReview: codes.has("dar.review") && scope !== "own",
    scope,
    userId: String(user?.id || user?._id || ""),
  };
};

const idOf = (value) => String(value?._id || value || "");

// The employee user behind a report (populated employee.user). "My
// reports" lists only one's own, unpopulated: pass own = true there.
export const isOwnReport = (report, perms) => idOf(report?.employee?.user) === perms.userId;

export const canEditReport = (report, perms, own) => perms.canEdit && own && EDITABLE_STATUSES.includes(report.overallStatus);

export const canAttachToReport = (report, perms, own) => perms.canEdit && own && ATTACHABLE_STATUSES.includes(report.overallStatus);

export const canReviewReport = (report, perms, own) => perms.canReview && !own && REVIEWABLE_STATUSES.includes(report.overallStatus);

// Hours: the stored total, else the lines' sum (older reports).
export const reportHours = (report) =>
  report?.totalHours ?? Math.round((report?.tasks || []).reduce((sum, line) => sum + (Number(line.hoursSpent) || 0), 0) * 100) / 100;

export const DAY_STATUS = {
  approved: { label: "Approved", tone: "bg-emerald-100 text-emerald-700" },
  submitted: { label: "Submitted", tone: "bg-blue-100 text-blue-700" },
  revision: { label: "Revise", tone: "bg-amber-100 text-amber-800" },
  rejected: { label: "Rejected", tone: "bg-rose-100 text-rose-700" },
  draft: { label: "Draft", tone: "bg-slate-200 text-slate-700" },
  due: { label: "Due", tone: "bg-indigo-100 text-indigo-700" },
  missing: { label: "Missing", tone: "bg-rose-600 text-white" },
  not_expected: { label: "Off", tone: "bg-slate-100 text-slate-400" },
};

export const HISTORY_LABELS = {
  created: "Created",
  draft_saved: "Draft saved",
  submitted: "Submitted",
  resubmitted: "Resubmitted",
  approved: "Approved",
  rejected: "Rejected",
  revision_requested: "Sent back for revision",
  reopened: "Review reopened",
};

// "No data" instead of zero when a number can't be computed.
export const orNoData = (value, suffix = "") => (value === null || value === undefined ? "No data" : `${value}${suffix}`);
