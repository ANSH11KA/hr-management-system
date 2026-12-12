import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Cake, PartyPopper } from "lucide-react";

import { errMsg } from "../../api";
import HomeCard from "../home/HomeCard";
import { TAGS } from "../home/calendarUtils";
import { celebrationsApi, dayLabel, yearsText } from "./celebrationUtils";
import Photo from "./Photo";

// Home dashboard, for everyone: birthdays (day and month only) and work
// anniversaries of active employees, today and the next 7 days. Hidden
// birthdays come only to their owner, marked.
export default function CelebrationsCard() {
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    celebrationsApi
      .upcoming()
      .then((data) => alive && setState({ loading: false, error: "", data }))
      .catch((err) => alive && setState({ loading: false, error: errMsg(err), data: null }));
    return () => {
      alive = false;
    };
  }, [reload]);

  const items = state.data?.items || [];
  const today = state.data?.today;

  return (
    <HomeCard
      title="Celebrations"
      subtitle="Birthdays and work anniversaries, today and the next 7 days"
      right={
        <Link to="/celebrations" className="text-label font-medium text-accent hover:underline">
          See all
        </Link>
      }
      loading={state.loading}
      error={state.error}
      onRetry={() => {
        setState((s) => ({ ...s, loading: true }));
        setReload((n) => n + 1);
      }}
      empty={!items.length}
      emptyText="No birthdays or work anniversaries in the next 7 days."
    >
      <ul className="-mx-3 -my-3">
        {items.map((item) => {
          const isToday = item.date === today;
          const tag = TAGS[item.kind];
          return (
            <li
              key={`${item.kind}-${item.employee._id}-${item.date}`}
              className={`flex items-center gap-2.5 border-b border-divider-row px-3 py-2 last:border-b-0 ${isToday ? "bg-accent-soft" : ""}`}
            >
              <Photo employee={item.employee} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ui font-medium text-ink" title={item.employee.name}>
                  {item.employee.name}
                  {item.self && <span className="ml-1.5 text-label font-normal text-ink-muted">(you)</span>}
                </span>
                <span className="block truncate text-label text-ink-muted">
                  {item.kind === "birthday"
                    ? `Birthday${item.hidden ? " · hidden from others" : ""}`
                    : `${yearsText(item.years)} at the company`}
                  {item.employee.designation ? ` · ${item.employee.designation}` : ""}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5">
                <span className={`badge ${tag.className}`}>
                  {item.kind === "birthday" ? <Cake size={12} aria-hidden="true" /> : <PartyPopper size={12} aria-hidden="true" />}
                  <span>{tag.label}</span>
                </span>
                <span className={`text-label ${isToday ? "font-semibold text-accent" : "text-ink-muted"}`}>{dayLabel(item.date, today)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </HomeCard>
  );
}
