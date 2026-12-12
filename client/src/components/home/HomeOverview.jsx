import { useEffect, useState } from "react";
import { AlertTriangle, CalendarOff, CalendarDays, Clock, UserCheck } from "lucide-react";

import { errMsg } from "../../api";
import { NumberCard, NumberCards } from "../shared/NumberCards";
import HomeCard from "./HomeCard";
import AttendanceDonut from "./AttendanceDonut";
import PresentEachDay from "./PresentEachDay";
import DepartmentBars from "./DepartmentBars";
import MonthCalendar from "./MonthCalendar";
import DayList from "./DayList";
import { dayItems } from "./calendarUtils";
import HoursLine from "./HoursLine";
import { MyDay, PendingApprovals } from "./MyDayAndApprovals";
import { homeApi, longDay, noAttendanceReason, shown, todayIST } from "./homeUtils";

// The Home dashboard for HR (organisation) and managers (their team)
// (docs/HOME_DASHBOARD.md). One selected day drives every card; default
// today. "In office" and "Meetings" stay hidden until their data exists.
export default function HomeOverview({ dashboard, work, workError, children }) {
  const [selected, setSelected] = useState(todayIST);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [month, setMonth] = useState(() => todayIST().slice(0, 7));
  // Loaded months: { "YYYY-MM": { data, error } }. The selected day's
  // month stays loaded while another month is shown.
  const [cals, setCals] = useState({});
  const [calReload, setCalReload] = useState(0);

  useEffect(() => {
    let alive = true;
    homeApi
      .calendar(month)
      .then((result) => alive && setCals((all) => ({ ...all, [month]: { data: result, error: "" } })))
      .catch((err) => alive && setCals((all) => ({ ...all, [month]: { data: null, error: errMsg(err) } })));
    return () => {
      alive = false;
    };
  }, [month, calReload]);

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
    if (date.slice(0, 7) !== month) setMonth(date.slice(0, 7));
  };
  const retry = () => {
    setLoading(true);
    setReload((n) => n + 1);
  };

  const today = todayIST();
  const shownCal = cals[month];
  const dayCal = cals[selected.slice(0, 7)];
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

      <div className="grid gap-3 xl:grid-cols-3">
        <HomeCard
          title="Calendar"
          subtitle="H holiday · A announcement · T important task · B birthday · W work anniversary"
          loading={!shownCal}
          error={shownCal?.error}
          onRetry={() => setCalReload((n) => n + 1)}
        >
          {shownCal?.data && <MonthCalendar month={month} onMonth={setMonth} calendar={shownCal.data} today={today} selected={selected} onSelect={select} />}
        </HomeCard>

        <div className="flex min-w-0 flex-col gap-3">
          <HomeCard
            title="On this day"
            subtitle={longDay(selected)}
            loading={!dayCal}
            error={dayCal?.error}
            onRetry={() => {
              setMonth(selected.slice(0, 7));
              setCalReload((n) => n + 1);
            }}
          >
            {dayCal?.data && <DayList items={dayItems(dayCal.data, selected)} />}
          </HomeCard>
          <HomeCard
            title="Average working hours"
            subtitle="Last 6 working days, per person who checked out"
            {...state}
            empty={current && !current.hoursByDay?.length}
            emptyText="No working days to show."
          >
            {current && <HoursLine key={selected} days={current.hoursByDay} />}
          </HomeCard>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <MyDay work={work} error={workError} />
          <PendingApprovals dashboard={dashboard} work={work} error={workError} />
        </div>
      </div>

      {typeof children === "function" ? children({ selected, select, overview: current }) : children}
    </div>
  );
}
