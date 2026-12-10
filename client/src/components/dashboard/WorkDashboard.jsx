// Work widgets from GET /dashboard/work: mine, my team's and the
// organisation's. The server decides which sections the user gets from
// their permissions; numbers nothing backs come as null and show
// "No data".
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Award, CheckCircle2, ClipboardList, Clock, FileText, LifeBuoy, ListTodo, Timer, Users } from "lucide-react";
import api, { errMsg } from "../../api";
import { StatCard } from "./StatCard";
import { SectionHeader } from "./SectionHeader";
import { ListCard } from "./ListCard";

const noData = (value, suffix = "") => (value === null || value === undefined ? "No data" : `${value}${suffix}`);
const day = (date) => new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });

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
const DAR_TONE = { approved: "green", submitted: "indigo", revision: "amber", rejected: "red", missing: "red", draft: "amber", due: "sky", not_expected: "violet" };
const PRIORITY_TONE = { Urgent: "bg-rose-100 text-rose-700", High: "bg-amber-100 text-amber-700", Medium: "bg-sky-100 text-sky-700", Low: "bg-slate-100 text-slate-600" };

// Number cards: one row, never wraps (UI redesign spec).
const grid = "number-cards";

function taskRow(task) {
  return (
    <>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-800">{task.title}</p>
        <p className="text-xs text-slate-500">
          {task.assignee ? `${task.assignee.name} · ` : ""}due {day(task.dueDate)}
        </p>
      </div>
      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${PRIORITY_TONE[task.priority] || PRIORITY_TONE.Medium}`}>{task.priority}</span>
    </>
  );
}

function Table({ title, subtitle, head, rows, empty }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-xs text-slate-400">{empty}</p>
      ) : (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {head.map((h) => (
                  <th key={h} className="px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((cells, i) => (
                <tr key={i} className="border-t border-slate-100">
                  {cells.map((cell, j) => (
                    <td key={j} className={`px-3 py-2 ${cell === "No data" ? "text-slate-400" : "text-slate-700"}`}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// --------------------------------------------------
// Mine
// --------------------------------------------------
function MySection({ me }) {
  const cards = [];
  if (me.tasks) {
    cards.push(
      { label: "My open tasks", value: me.tasks.open, icon: ListTodo, tone: "indigo", to: "/tasks", description: `${me.tasks.pending} pending, ${me.tasks.inProgress} in progress, ${me.tasks.onHold} on hold. Helping on ${me.tasks.helping}.` },
      { label: "Overdue", value: me.tasks.overdue, icon: AlertTriangle, tone: me.tasks.overdue ? "red" : "green", to: "/tasks", description: "Open tasks past their due date." },
      { label: "Completed this month", value: me.tasks.completedThisMonth, icon: CheckCircle2, tone: "green", to: "/tasks", description: `On time: ${noData(me.tasks.onTimeRate, "%")}.` }
    );
  }
  if (me.dar) {
    const status = me.dar.today;
    cards.push({ label: "Today's DAR", value: DAR_LABEL[status] || "No data", icon: FileText, tone: DAR_TONE[status] || "sky", to: "/reports", description: `Yesterday: ${DAR_LABEL[me.dar.yesterday] || "No data"}.` });
  }
  if (me.hours) {
    cards.push({ label: "Hours this week", value: noData(me.hours.weekAttended, " h/day"), icon: Timer, tone: "violet", to: "/attendance", description: `Reported in DARs: ${noData(me.hours.weekReported, " h/day")}.` });
  }
  if (me.help) {
    cards.push({ label: "Help requests", value: me.help.asked + me.help.helping, icon: LifeBuoy, tone: me.help.toAnswer ? "amber" : "sky", to: "/tasks", description: `${me.help.asked} asked by you, helping on ${me.help.helping}, ${me.help.toAnswer} waiting for your answer.` });
  }
  if (me.performance) {
    const open = me.performance.open;
    cards.push({
      label: "My review",
      value: open ? open.status : "None open",
      icon: Award,
      tone: open?.yourTurn ? "amber" : "indigo",
      to: open ? `/performance?review=${open._id}` : "/performance",
      description: open ? `${open.periodKey}${open.yourTurn ? ": your self-assessment is due." : "."}` : "No review is open for you.",
    });
  }

  return (
    <section className="space-y-3">
      <SectionHeader title="My work" subtitle="Your tasks, reports, hours and review." />
      <div className={grid}>
        {cards.map((c) => (
          <StatCard key={c.label} {...c} />
        ))}
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        {me.tasks && <ListCard title="Upcoming deadlines" subtitle="Open tasks due in the next 7 days" empty="Nothing due this week." items={me.tasks.upcoming} render={taskRow} link="/tasks" />}
        {me.hours && (
          <Table
            title="Daily working hours"
            subtitle="Attended (check-in to check-out) and reported in your DAR"
            head={["Day", "Attended", "Reported", "DAR"]}
            rows={me.hours.days.map((d) => [day(d.date), noData(d.attended, " h"), noData(d.reported, " h"), DAR_LABEL[me.dar?.week?.find((w) => w.date === d.date)?.status] || ""])}
            empty="No days yet."
          />
        )}
      </div>
    </section>
  );
}

// --------------------------------------------------
// Team or organisation
// --------------------------------------------------
function GroupSection({ data, org }) {
  const cards = [{ label: org ? "Employees" : "Team members", value: data.size, icon: Users, tone: "indigo", to: org ? "/employees" : "/tasks", description: org ? "Active and on probation." : "Your direct and indirect reports." }];
  if (data.tasks) {
    cards.push(
      { label: org ? "Open tasks" : "Team open tasks", value: data.tasks.open, icon: ClipboardList, tone: "indigo", to: "/tasks", description: `${data.tasks.pending} pending, ${data.tasks.inProgress} in progress, ${data.tasks.onHold} on hold.` },
      { label: "Overdue tasks", value: data.tasks.overdue, icon: AlertTriangle, tone: data.tasks.overdue ? "red" : "green", to: "/tasks", description: "Open tasks past their due date." },
      { label: "Completed this month", value: data.tasks.completedThisMonth, icon: CheckCircle2, tone: "green", to: "/tasks", description: `On time: ${noData(data.tasks.onTimeRate, "%")}.` }
    );
  }
  if (data.dar) {
    const y = data.dar.yesterday;
    cards.push(
      { label: "Yesterday's DARs", value: `${y.submitted + y.approved + y.revision + y.rejected} in`, icon: FileText, tone: y.missing ? "amber" : "green", to: "/reports", description: `${y.missing} missing, ${y.not_expected} not expected (off, holiday or leave).` },
      { label: "DARs to review", value: data.dar.awaitingReview, icon: Clock, tone: data.dar.awaitingReview ? "amber" : "green", to: "/reports", description: "Submitted and waiting for a decision." }
    );
  }
  if (data.help) {
    cards.push({ label: "Help requests", value: data.help.open, icon: LifeBuoy, tone: data.help.waitingForYou ? "amber" : "sky", to: "/tasks", description: `${data.help.waitingForYou} waiting for your review.` });
  }
  if (data.performance) {
    cards.push({
      label: "Performance reviews",
      value: data.performance.open,
      icon: Award,
      tone: data.performance.yourTurn || data.performance.awaitingHr ? "amber" : "indigo",
      to: "/performance",
      description: `Open for ${data.performance.periods.join(" and ")}. ${data.performance.yourTurn} waiting for evaluation${org ? `, ${data.performance.awaitingHr} waiting for HR` : ""}.`,
    });
  }
  if (data.pending) cards.push({ label: "Leave to review", value: data.pending.leaves, icon: Clock, tone: data.pending.leaves ? "amber" : "green", to: "/leaves", description: "Pending leave requests." });

  const productivity = data.productivity;
  const comparison = data.performance?.comparison;
  return (
    <section className="space-y-3">
      <SectionHeader title={org ? "Organisation" : "My team"} subtitle={org ? "Everyone in the organisation." : "Your direct and indirect reports, without you."} />
      <div className={grid}>
        {cards.map((c) => (
          <StatCard key={c.label} {...c} />
        ))}
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        {data.tasks && <ListCard title="Overdue tasks" subtitle="Oldest first" empty="Nothing overdue." items={data.tasks.overdueList} render={taskRow} link="/tasks" />}
        {data.dar && (
          <ListCard
            title="Missing DARs yesterday"
            subtitle={day(data.dar.yesterday.date)}
            empty="Nobody is missing a report."
            items={data.dar.yesterday.missingPeople.filter(Boolean)}
            render={(p) => (
              <>
                <span className="text-sm font-semibold text-slate-800">{p.name}</span>
                <span className="text-xs text-slate-500">{p.department}</span>
              </>
            )}
            link="/reports"
          />
        )}
      </div>
      {productivity && (
        <Table
          title={org ? "Productivity by department" : "Team productivity"}
          subtitle={`Month to date (${productivity.from} to ${productivity.to}), from tasks, attendance and DARs`}
          head={org ? ["Department", "People", "Tasks done", "On time", "Punctuality", "DAR rate"] : ["Employee", "Tasks done", "On time", "Late days", "DAR rate", "DAR hours/day"]}
          rows={
            org
              ? productivity.departments.map((d) => [d.department, d.employees, d.tasksCompleted, noData(d.onTimeRate, "%"), noData(d.punctualityRate, "%"), noData(d.darSubmissionRate, "%")])
              : productivity.rows.map((r) => [r.employee.name, r.tasksCompleted, noData(r.onTimeRate, "%"), noData(r.lateDays), noData(r.darSubmissionRate, "%"), noData(r.darAverageHours)])
          }
          empty="Nobody to show."
        />
      )}
      {comparison && (
        <Table
          title="Team performance comparison"
          subtitle={
            <>
              Reviews for {comparison.period}.{" "}
              <Link to="/performance" className="font-semibold text-indigo-600">
                Full report
              </Link>
            </>
          }
          head={["Department", "People", "Completed", "Avg final rating", "On time", "DAR rate"]}
          rows={comparison.departments.map((d) => [d.department, d.employees, d.completed, noData(d.averageFinalRating), noData(d.onTimeRate, "%"), noData(d.darSubmissionRate, "%")])}
          empty="No reviews for this period."
        />
      )}
    </section>
  );
}

// onData: optional; gets the loaded data (or an error) so the Home
// dashboard's "My day" and "Pending approvals" use the same request.
export default function WorkDashboard({ reloadKey, onData }) {
  const [state, setState] = useState({ key: -1, data: null, error: "" });

  useEffect(() => {
    let ignore = false;
    api
      .get("/dashboard/work")
      .then((res) => {
        if (ignore) return;
        setState({ key: reloadKey, data: res.data, error: "" });
        onData?.({ data: res.data, error: "" });
      })
      .catch((err) => {
        if (ignore) return;
        setState({ key: reloadKey, data: null, error: errMsg(err) });
        onData?.({ data: null, error: errMsg(err) });
      });
    return () => {
      ignore = true;
    };
    // onData is read when the request ends; reloading on its identity is not wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  if (state.error) return <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">Work overview failed to load: {state.error}</p>;
  if (!state.data) return <div className="h-40 animate-pulse rounded-xl bg-slate-100" />;
  const { me, team, org } = state.data;
  return (
    <div className="space-y-6">
      {me && <MySection me={me} />}
      {team && <GroupSection data={team} />}
      {org && <GroupSection data={org} org />}
    </div>
  );
}
