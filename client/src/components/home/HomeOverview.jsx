import { useEffect, useState } from "react";
import { AlertTriangle, CalendarOff, CalendarDays, Clock, UserCheck } from "lucide-react";

import { errMsg } from "../../api";
import { NumberCard, NumberCards } from "../shared/NumberCards";
import HomeCard from "./HomeCard";
import AttendanceDonut from "./AttendanceDonut";
import PresentEachDay from "./PresentEachDay";
import DepartmentBars from "./DepartmentBars";
import { homeApi, longDay, noAttendanceReason, shown, todayIST } from "./homeUtils";

// The Home dashboard for HR (organisation) and managers (their team)
// (docs/HOME_DASHBOARD.md). One selected day drives every card; default
// today. "In office" and "Meetings" stay hidden until their data exists.
export default function HomeOverview({ children }) {
  const [selected, setSelected] = useState(todayIST);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    homeApi
      .overview(selected)
      .then((result) => {
        if (!alive) return;
        setData(result);
        setError("");
      })
      .catch((err) => alive && setError(errMsg(err)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [selected, reload]);

  const select = (date) => {
    if (date === selected) return;
    setLoading(true);
    setSelected(date);
  };
  const retry = () => {
    setLoading(true);
    setReload((n) => n + 1);
  };

  const today = todayIST();
  const current = data?.date === selected ? data : null;
  const counts = current?.counts;
  const reason = noAttendanceReason(current);
  const tasks = current?.importantTasks;
  const cardsLoading = loading && !current;
  const state = { loading: loading && !current, error: !current && error ? error : "", onRetry: retry };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ui text-ink" aria-live="polite">
          Showing <span className="font-semibold">{longDay(selected)}</span>
          {selected === today ? <span className="text-ink-muted"> (today)</span> : null}
          {loading && current === null && !error ? <span className="text-ink-muted"> · loading…</span> : null}
        </p>
        <button type="button" onClick={() => select(today)} disabled={selected === today} className="btn-secondary btn-sm">
          <CalendarDays size={14} aria-hidden="true" /> Today
        </button>
      </div>

      <NumberCards label="The selected day">
        <NumberCard
          label="Present"
          icon={UserCheck}
          to="/attendance"
          loading={cardsLoading}
          value={shown(counts?.present)}
          detail={reason || (counts ? `On time ${counts.onTime} · Late ${counts.late} · ${counts.expected} expected` : "")}
        />
        <NumberCard
          label="On leave"
          icon={CalendarOff}
          to="/leaves"
          loading={cardsLoading}
          value={shown(counts?.onLeave)}
          detail={current?.day?.future ? "Approved leave so far." : "Approved leave covering this day."}
        />
        <NumberCard
          label="Late"
          icon={Clock}
          to="/attendance"
          loading={cardsLoading}
          value={shown(counts?.late)}
          detail={reason || "Checked in after the shift start and grace time."}
        />
        <NumberCard
          label="Important tasks"
          icon={AlertTriangle}
          to="/tasks"
          loading={cardsLoading}
          value={tasks ? tasks.due : "—"}
          detail={tasks ? `High or Urgent, not completed, due this day. ${tasks.overdue} overdue.` : "You can't see tasks."}
        />
      </NumberCards>

      <div className="grid gap-3 xl:grid-cols-3">
        <HomeCard title="Attendance" subtitle={longDay(selected)} {...state}>
          {current && <AttendanceDonut key={selected} counts={counts} reason={reason} />}
        </HomeCard>

        <HomeCard
          title="Present each day"
          subtitle="Last 7 working days. Click a day to show it."
          {...state}
          empty={current && !current.presentByDay?.length}
          emptyText="No working days to show."
        >
          {current && <PresentEachDay key={selected} days={current.presentByDay} selected={selected} onSelect={select} />}
        </HomeCard>

        <HomeCard
          title="Present by department"
          subtitle={longDay(selected)}
          {...state}
          empty={current && !current.departments?.length}
          emptyText={reason || "No departments to show."}
        >
          {current && <DepartmentBars key={selected} rows={current.departments} />}
        </HomeCard>
      </div>

      {typeof children === "function" ? children({ selected, select, overview: current }) : children}
    </div>
  );
}
