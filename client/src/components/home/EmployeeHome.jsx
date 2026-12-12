import { useEffect, useState } from "react";
import { AlertTriangle, CalendarDays, Clock, LogIn, UserCheck } from "lucide-react";

import { errMsg } from "../../api";
import { NumberCard, NumberCards } from "../shared/NumberCards";
import HomeCard from "./HomeCard";
import MonthCalendar from "./MonthCalendar";
import DayList from "./DayList";
import { dayItems } from "./calendarUtils";
import { MyDay } from "./MyDayAndApprovals";
import { clock, homeApi, hoursText, longDay, myDayStatus, todayIST } from "./homeUtils";

// The Home dashboard for employees (docs/HOME_DASHBOARD.md, part D): their
// own day, own attendance month, own important tasks, holidays and
// announcements. One request per month (GET /dashboard/me); nothing about
// other people. One selected day drives the cards; default today.

const MONTH_ROWS = [
  ["Present", "Present"],
  ["Late", "Late"],
  ["Half Day", "Half day"],
  ["Leave", "On leave"],
  ["Absent", "Absent"],
];

function MonthSummary({ summary }) {
  return (
    <ul className="space-y-1.5">
      {MONTH_ROWS.map(([key, label]) => (
        <li key={key} className="flex items-center gap-2 text-ui">
          <span className="min-w-0 flex-1 truncate text-ink">{label}</span>
          <span className="font-semibold tabular-nums text-ink">{summary?.[key] || 0}</span>
        </li>
      ))}
      <li className="flex items-center gap-2 border-t border-divider pt-1.5 text-label text-ink-muted">
        <span className="min-w-0 flex-1">Late arrivals · early departures</span>
        <span className="tabular-nums">
          {summary?.LateArrival || 0} · {summary?.EarlyDeparture || 0}
        </span>
      </li>
    </ul>
  );
}

export default function EmployeeHome({ work, workError }) {
  const today = todayIST();
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(() => today.slice(0, 7));
  // Loaded months: { "YYYY-MM": { data, error } }.
  const [months, setMonths] = useState({});
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    homeApi
      .me(month)
      .then((data) => alive && setMonths((all) => ({ ...all, [month]: { data, error: "" } })))
      .catch((err) => alive && setMonths((all) => ({ ...all, [month]: { data: null, error: errMsg(err) } })));
    return () => {
      alive = false;
    };
  }, [month, reload]);

  const select = (date) => {
    setSelected(date);
    if (date.slice(0, 7) !== month) setMonth(date.slice(0, 7));
  };
  const retry = () => setReload((n) => n + 1);

  const shownMonth = months[month];
  const dayMonth = months[selected.slice(0, 7)];
  const day = dayMonth?.data?.days?.find((d) => d.date === selected) || null;
  const status = myDayStatus(day, today);
  const cardsLoading = !dayMonth;
  const tasks = dayMonth?.data?.tasks;
  const dueToday = tasks ? tasks.filter((t) => t.date === selected).length : null;
  const notes = shownMonth?.data ? Object.fromEntries(shownMonth.data.days.map((d) => [d.date, myDayStatus(d, today).short]).filter(([, s]) => s)) : {};

  const statusDetail = (() => {
    if (!day) return "";
    if (day.kind === "holiday") return day.holiday ? `Holiday: ${day.holiday}` : "Holiday";
    if (day.leave) return `${day.leave.leaveType || "Leave"}${day.leave.dayType === "HalfDay" ? ` (half day${day.leave.halfDaySession ? `, ${day.leave.halfDaySession.toLowerCase()} half` : ""})` : ""}, approved`;
    if (day.isLate) return "Checked in after the shift start and grace time.";
    if (day.leftEarly) return "Left before the shift ended.";
    return "Your attendance for this day.";
  })();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ui text-ink" aria-live="polite">
          Showing <span className="font-semibold">{longDay(selected)}</span>
          {selected === today ? <span className="text-ink-muted"> (today)</span> : null}
          {cardsLoading && !dayMonth?.error ? <span className="text-ink-muted"> · loading…</span> : null}
        </p>
        <button type="button" onClick={() => select(today)} disabled={selected === today} className="btn-secondary btn-sm">
          <CalendarDays size={14} aria-hidden="true" /> Today
        </button>
      </div>

      <NumberCards label="Your selected day">
        <NumberCard label="My status" icon={UserCheck} to="/attendance" loading={cardsLoading} value={status.label} detail={statusDetail} />
        <NumberCard
          label="Checked in"
          icon={LogIn}
          to="/attendance"
          loading={cardsLoading}
          value={clock(day?.checkInAt)}
          detail={day?.checkInAt ? (day.checkOutAt ? `Checked out ${clock(day.checkOutAt)}` : "Not checked out yet.") : "No check-in on this day."}
        />
        <NumberCard
          label="Hours worked"
          icon={Clock}
          to="/attendance"
          loading={cardsLoading}
          value={hoursText(day?.workingMinutes)}
          detail="Lunch excluded; counted at check-out."
        />
        <NumberCard
          label="Important tasks"
          icon={AlertTriangle}
          to="/tasks"
          loading={cardsLoading}
          value={dueToday === null ? "—" : dueToday}
          detail={tasks ? `Yours, High or Urgent, not completed, due this day. ${dayMonth.data.overdueTasks ?? 0} overdue.` : "You can't see tasks."}
        />
      </NumberCards>

      <div className="grid gap-3 xl:grid-cols-3">
        <HomeCard title="Calendar" subtitle="H holiday · A announcement · T your important task · B birthday · W work anniversary" loading={!shownMonth} error={shownMonth?.error} onRetry={retry}>
          {shownMonth?.data && (
            <MonthCalendar
              month={month}
              onMonth={setMonth}
              calendar={shownMonth.data}
              today={today}
              selected={selected}
              onSelect={select}
              notes={notes}
              noteLegend="Small text: your attendance that day"
            />
          )}
        </HomeCard>

        <div className="flex min-w-0 flex-col gap-3">
          <HomeCard title="On this day" subtitle={longDay(selected)} loading={!dayMonth} error={dayMonth?.error} onRetry={retry}>
            {dayMonth?.data && <DayList items={dayItems(dayMonth.data, selected)} />}
          </HomeCard>
          <HomeCard title="My attendance this month" subtitle={longDay(`${month}-01`).replace(/^\w+, 1 /, "")} loading={!shownMonth} error={shownMonth?.error} onRetry={retry}>
            {shownMonth?.data && <MonthSummary summary={shownMonth.data.summary} />}
          </HomeCard>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <MyDay work={work} error={workError} />
        </div>
      </div>
    </div>
  );
}
