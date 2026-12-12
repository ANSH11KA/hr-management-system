import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

import HomeCard from "./HomeCard";

// My day and Pending approvals for HR and managers. No API calls of their
// own: they read what the page already loads (GET /dashboard and
// GET /dashboard/work), and link to the same pages the cards below do.
const DAR_LABEL = {
  approved: "Approved",
  submitted: "Submitted",
  revision: "Revision needed",
  rejected: "Rejected",
  missing: "Missing",
  draft: "Draft",
  due: "Due",
  not_expected: "Not expected",
};
const DAR_TONE = { approved: "badge-ok", submitted: "badge-info", revision: "badge-warn", rejected: "badge-danger", missing: "badge-danger", draft: "badge-warn", due: "badge-info", not_expected: "badge-neutral" };
const noData = (value, suffix = "") => (value === null || value === undefined ? "No data" : `${value}${suffix}`);

function Rows({ rows }) {
  return (
    <ul className="-mx-3 -my-3">
      {rows.map((row) => (
        <li key={row.label} className="border-b border-divider-row last:border-b-0">
          <Link to={row.to} className="flex items-center gap-2.5 px-3 py-[9px] hover:bg-surface-subtle">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-ui font-medium text-ink">{row.label}</span>
              {row.note && <span className="block truncate text-label text-ink-muted">{row.note}</span>}
            </span>
            {row.badge ? (
              <span className={`badge shrink-0 ${row.tone || "badge-neutral"}`}>{row.badge}</span>
            ) : (
              <span className={`shrink-0 text-ui font-bold tabular-nums ${row.value ? "text-ink" : "text-ink-muted"}`}>{row.value}</span>
            )}
            <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-ink-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function MyDay({ work, error }) {
  const me = work?.me;
  const rows = [];
  if (me?.dar) {
    rows.push({
      label: "Today's daily report",
      to: "/reports",
      badge: DAR_LABEL[me.dar.today] || "No data",
      tone: DAR_TONE[me.dar.today],
      note: `Yesterday: ${DAR_LABEL[me.dar.yesterday] || "No data"}`,
    });
  }
  if (me?.tasks) {
    rows.push({ label: "My open tasks", to: "/tasks", value: me.tasks.open, note: `${me.tasks.overdue} overdue · ${me.tasks.inProgress} in progress` });
  }
  if (me?.hours) {
    rows.push({ label: "Hours this week", to: "/attendance", badge: noData(me.hours.weekAttended, " h/day"), tone: "badge-neutral", note: `Reported in daily reports: ${noData(me.hours.weekReported, " h/day")}` });
  }
  if (me?.performance) {
    const open = me.performance.open;
    rows.push({
      label: "My review",
      to: open ? `/performance?review=${open._id}` : "/performance",
      badge: open ? open.status : "None open",
      tone: open?.yourTurn ? "badge-warn" : "badge-neutral",
      note: open ? open.periodKey : "",
    });
  }
  return (
    <HomeCard
      title="My day"
      subtitle="Your own report, tasks and hours."
      loading={!work && !error}
      error={error}
      empty={work && !rows.length}
      emptyText="Nothing of your own to show: this account has no employee profile."
    >
      <Rows rows={rows} />
    </HomeCard>
  );
}

export function PendingApprovals({ dashboard, work, error }) {
  const admin = dashboard?.role === "hr";
  const rows = [];
  if (admin && dashboard.pendingLeaves !== undefined) {
    rows.push({ label: "Leave requests", note: "Waiting for HR review", to: "/leaves?status=Pending", value: dashboard.pendingLeaves });
  }
  if (!admin && work?.team?.pending) {
    rows.push({ label: "Leave requests", note: "From your team", to: "/leaves", value: work.team.pending.leaves });
  }
  if (dashboard?.role === "manager") {
    rows.push(
      { label: "Report tasks to review", note: "Daily reports waiting for you", to: "/reports?filter=pending-review", value: dashboard.pendingReviews ?? 0 },
      { label: "Overdue reviews", note: "Past their review deadline", to: "/reports?filter=overdue", value: dashboard.overdueReviews ?? 0 },
      { label: "Open blockers", note: "Raised in daily reports", to: "/reports?filter=blockers", value: dashboard.openBlockers ?? 0 }
    );
  }
  const group = work?.org || work?.team;
  if (group?.performance?.yourTurn) {
    rows.push({ label: "Performance reviews", note: "Waiting for your evaluation", to: "/performance", value: group.performance.yourTurn });
  }
  if (work?.me?.help?.toAnswer) {
    rows.push({ label: "Help requests", note: "Waiting for your answer", to: "/tasks", value: work.me.help.toAnswer });
  }
  const waiting = rows.reduce((sum, row) => sum + (Number(row.value) || 0), 0);
  return (
    <HomeCard
      title="Pending approvals"
      subtitle={rows.length ? `${waiting} waiting` : ""}
      loading={!dashboard || (!work && !error)}
      empty={dashboard && !rows.length}
      emptyText="Nothing is waiting for you."
    >
      <Rows rows={rows} />
    </HomeCard>
  );
}
