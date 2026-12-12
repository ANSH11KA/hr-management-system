import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";

import { errMsg } from "../../api";
import HomeCard from "../home/HomeCard";
import { celebrationsApi, initials } from "./celebrationUtils";

// Home dashboard, for everyone: the awards whose period includes today
// (Employee of the Year, Month, Week).
export default function RecognitionCard() {
  const [state, setState] = useState({ loading: true, error: "", awards: [] });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    celebrationsApi
      .currentAwards()
      .then((data) => alive && setState({ loading: false, error: "", awards: data.awards || [] }))
      .catch((err) => alive && setState({ loading: false, error: errMsg(err), awards: [] }));
    return () => {
      alive = false;
    };
  }, [reload]);

  return (
    <HomeCard
      title="Recognition"
      subtitle="Current awards"
      loading={state.loading}
      error={state.error}
      onRetry={() => {
        setState((s) => ({ ...s, loading: true }));
        setReload((n) => n + 1);
      }}
      empty={!state.awards.length}
      emptyText="No awards for the current week, month or year yet."
    >
      <ul className="space-y-2.5">
        {state.awards.map((award) => (
          <li key={award._id} className="flex items-start gap-3 rounded-md border border-divider p-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-tag-task-bg text-tag-task-fg" aria-hidden="true">
              <Trophy size={16} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-label font-semibold uppercase tracking-wide text-tag-task-fg">{award.typeLabel}</span>
                <span className="text-label text-ink-muted">{award.periodLabel}</span>
              </span>
              <span className="mt-0.5 flex items-center gap-2">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-subtle text-[11px] font-semibold text-ink" aria-hidden="true">
                  {initials(award.employee?.name)}
                </span>
                <span className="min-w-0 truncate text-ui font-semibold text-ink" title={award.employee?.name}>
                  {award.employee?.name}
                </span>
              </span>
              {award.employee?.designation && <span className="block truncate text-label text-ink-muted">{award.employee.designation}</span>}
              <span className="mt-1 block whitespace-pre-line break-words text-label text-ink">{award.reason}</span>
            </span>
          </li>
        ))}
      </ul>
    </HomeCard>
  );
}
