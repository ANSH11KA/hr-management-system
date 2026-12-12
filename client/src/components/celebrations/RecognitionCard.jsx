import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Trophy } from "lucide-react";

import { errMsg } from "../../api";
import HomeCard from "../home/HomeCard";
import { celebrationsApi } from "./celebrationUtils";
import Photo from "./Photo";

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
      empty={!state.awards.length}
      emptyText="No awards for the current week, month or year yet."
    >
      <ul className="space-y-2.5">
        {state.awards.map((award) => (
          <li key={award._id} className="flex items-start gap-3 rounded-md border border-divider p-2.5">
            <Photo employee={award.employee} size={36} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-tag-award-bg px-2 py-0.5 text-label font-semibold text-tag-award-fg">
                  <Trophy size={12} aria-hidden="true" /> {award.typeLabel}
                </span>
                <span className="text-label text-ink-muted">{award.periodLabel}</span>
              </span>
              <span className="mt-1 block min-w-0 truncate text-ui font-semibold text-ink" title={award.employee?.name}>
                {award.employee?.name}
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
