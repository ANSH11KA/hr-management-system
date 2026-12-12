import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";

import { errMsg } from "../../api";
import { PHOTO_NOTE, celebrationsApi } from "./celebrationUtils";

// Profile: "Show my birthday" (the person's own choice; default shown) and
// the person's awards, newest first.
export default function ProfileCelebrations({ employeeId }) {
  const [me, setMe] = useState(null);
  const [awards, setAwards] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([celebrationsApi.upcoming(), celebrationsApi.employeeAwards(employeeId)])
      .then(([celebrations, mine]) => {
        if (!alive) return;
        setMe(celebrations.me || { hideBirthday: false, hasBirthday: false });
        setAwards(mine.awards || []);
      })
      .catch((err) => alive && setError(errMsg(err)));
    return () => {
      alive = false;
    };
  }, [employeeId]);

  const shown = me ? !me.hideBirthday : true;

  const toggle = async () => {
    if (!me || saving) return;
    setSaving(true);
    setError("");
    setSaved("");
    try {
      const result = await celebrationsApi.setHideBirthday(!me.hideBirthday);
      setMe((m) => ({ ...m, hideBirthday: result.hideBirthday }));
      setSaved(result.hideBirthday ? "Your birthday is now hidden from others." : "Your birthday is now shown to others.");
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card space-y-4 p-6" aria-labelledby="celebrations-title">
      <h2 id="celebrations-title" className="text-base font-semibold text-slate-900">
        Celebrations and awards
      </h2>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p id="birthday-label" className="text-ui font-medium text-ink">
            Show my birthday to colleagues
          </p>
          <p className="text-label text-ink-muted">
            On the dashboard and calendar, only the day and month are shown, never the year or your age.
            {me && !me.hasBirthday ? " HR hasn't recorded your date of birth, so nothing is shown yet." : ""}
          </p>
          <p id="photo-note" className="mt-1 text-label text-ink-muted">
            {PHOTO_NOTE}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={shown}
          aria-labelledby="birthday-label"
          disabled={!me || saving}
          onClick={toggle}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${shown ? "bg-accent" : "bg-control-hover"}`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${shown ? "translate-x-5" : "translate-x-0.5"}`} />
        </button>
      </div>
      {saved && (
        <p role="status" className="text-label text-green-700">
          {saved}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-label text-red-700">
          {error}
        </p>
      )}

      <div>
        <p className="mb-2 text-ui font-medium text-ink">My awards</p>
        {awards === null && !error ? (
          <div className="h-12 animate-pulse rounded bg-surface-subtle" aria-busy="true" aria-label="Awards: loading" />
        ) : awards?.length ? (
          <ul className="space-y-2">
            {awards.map((award) => (
              <li key={award._id} className="flex items-start gap-3 rounded-md border border-divider p-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-tag-award-bg text-tag-award-fg" aria-hidden="true">
                  <Trophy size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-ui font-semibold text-ink">{award.typeLabel}</span>
                  <span className="block text-label text-ink-muted">{award.periodLabel}</span>
                  <span className="mt-1 block whitespace-pre-line break-words text-label text-ink">{award.reason}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          awards && <p className="text-label text-ink-muted">No awards yet.</p>
        )}
      </div>
    </section>
  );
}
