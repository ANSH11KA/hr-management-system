import { useCallback, useEffect, useState } from "react";
import { Cake, Check, Gift, PartyPopper, Pencil, Plus, ShieldCheck, Trophy } from "lucide-react";

import { errMsg } from "../api";
import { useAuth } from "../hooks/useAuth";
import { can } from "../utils/access";
import Photo from "../components/celebrations/Photo";
import Dialog from "../components/celebrations/Dialog";
import { AwardFormDialog } from "../components/celebrations/AwardDialogs";
import { AWARD_TYPES, celebrationsApi } from "../components/celebrations/celebrationUtils";
import { dayMonth, givenOn, inDaysLabel, roleLine, weekdayDate, yearsText } from "../components/celebrations/celebrationFormat";

// Celebrations, for everyone signed in: today's birthdays and work
// anniversaries, current awards, the next 7 days, past awards. Birthdays
// are day and month only; hidden ones never come from the server (except
// your own, marked). Award changes: award.manage.
const BAND = { birthday: "bg-tag-birthday-bg", anniversary: "bg-tag-anniversary-bg" };
const TAG = { birthday: "bg-tag-birthday-bg text-tag-birthday-fg", anniversary: "bg-tag-anniversary-bg text-tag-anniversary-fg" };
const ORDER = ["year", "month", "week"];

const useLoad = (fn, deps) => {
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    fn()
      .then((data) => alive && setState({ loading: false, error: "", data }))
      .catch((err) => alive && setState({ loading: false, error: errMsg(err), data: null }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return [state, reload];
};

function Section({ id, title, subtitle, right, children }) {
  return (
    <section aria-labelledby={id} className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 id={id} className="text-panel-title font-semibold text-ink">
            {title}
          </h2>
          {subtitle && <p className="text-label text-ink-muted">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

const Problem = ({ text }) => (
  <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-label text-red-700">
    {text}
  </p>
);
const Skeleton = ({ h = "h-40", label }) => <div className={`card ${h} animate-pulse bg-surface-subtle`} aria-busy="true" aria-label={`${label}: loading`} />;

function Tag({ kind, today }) {
  const Icon = kind === "birthday" ? Cake : PartyPopper;
  const label = kind === "birthday" ? (today ? "Birthday today" : "Birthday") : "Work anniversary";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-label font-semibold ${TAG[kind]}`}>
      <Icon size={13} aria-hidden="true" />
      {label}
    </span>
  );
}

const anniversaryLine = (item) => `${yearsText(item.years)} with ${item.company || "the company"}`;

function TodayCard({ item, onWished }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const birthday = item.kind === "birthday";
  const send = async () => {
    setBusy(true);
    setNote("");
    try {
      await celebrationsApi.wish(item.employee._id, item.kind);
      onWished(item);
    } catch (err) {
      if (err?.response?.status === 409 && /already/.test(errMsg(err))) onWished(item);
      else setNote(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="card flex min-w-0 flex-col overflow-hidden">
      <div className={`h-14 shrink-0 ${BAND[item.kind]}`} aria-hidden="true" />
      <div className="-mt-9 flex flex-1 flex-col items-center gap-1 px-4 pb-4 text-center">
        <Photo employee={item.employee} size={72} ring />
        <p className="mt-1 max-w-full truncate text-[15px] font-bold leading-5 text-ink" title={item.employee.name}>
          {item.employee.name}
          {item.self && <span className="ml-1 text-label font-normal text-ink-muted">(you)</span>}
        </p>
        {roleLine(item.employee) && <p className="max-w-full truncate text-label text-ink-muted">{roleLine(item.employee)}</p>}
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <Tag kind={item.kind} today />
          <span className="text-label text-ink">{birthday ? dayMonth(item.date) : anniversaryLine(item)}</span>
        </div>
        {item.hidden && <p className="text-label text-ink-muted">Hidden from others</p>}
        <div className="mt-auto w-full pt-3">
          {!item.self &&
            (item.wished ? (
              <p className="inline-flex items-center gap-1 text-label font-medium text-green-800" role="status">
                <Check size={14} aria-hidden="true" /> {birthday ? "Wishes sent" : "Congratulations sent"}
              </p>
            ) : (
              <button type="button" className="btn-secondary btn-sm" onClick={send} disabled={busy} aria-label={`${birthday ? "Send wishes to" : "Congratulate"} ${item.employee.name}`}>
                {birthday ? <Gift size={14} aria-hidden="true" /> : <PartyPopper size={14} aria-hidden="true" />}
                {busy ? "Sending…" : birthday ? "Send wishes" : "Congratulate"}
              </button>
            ))}
          {note && (
            <p role="alert" className="mt-1 text-label text-error">
              {note}
            </p>
          )}
        </div>
      </div>
    </li>
  );
}

function AwardCard({ award, manage, onChange }) {
  return (
    <li className="card flex min-w-0 flex-col gap-2 p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex items-center gap-1 rounded-full bg-tag-award-bg px-2 py-0.5 text-label font-semibold text-tag-award-fg">
          <Trophy size={13} aria-hidden="true" /> {award.typeLabel}
        </span>
        <span className="text-label text-ink-muted">{award.periodLabel}</span>
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <Photo employee={award.employee} size={64} />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold leading-5 text-ink" title={award.employee?.name}>
            {award.employee?.name}
          </p>
          {roleLine(award.employee) && <p className="truncate text-label text-ink-muted">{roleLine(award.employee)}</p>}
        </div>
      </div>
      <p className="whitespace-pre-line break-words text-ui text-ink">{award.reason}</p>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-label text-ink-muted">
          Given by {award.givenBy || "HR"} on {givenOn(award.givenAt)}
        </p>
        {manage && (
          <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(award)}>
            <Pencil size={14} aria-hidden="true" /> Change
          </button>
        )}
      </div>
    </li>
  );
}

function NotGiven({ type, label, manage, onGive }) {
  return (
    <li className="flex min-w-0 flex-col items-start justify-center gap-2 rounded-lg border-2 border-dashed border-control p-4">
      <span className="inline-flex items-center gap-1 rounded-full bg-tag-award-bg px-2 py-0.5 text-label font-semibold text-tag-award-fg">
        <Trophy size={13} aria-hidden="true" /> {label}
      </span>
      <p className="text-ui text-ink-muted">Not given yet</p>
      {manage && (
        <button type="button" className="btn-primary btn-sm" onClick={() => onGive(type)}>
          <Plus size={14} aria-hidden="true" /> Give this award
        </button>
      )}
    </li>
  );
}

const FILTERS = [
  ["all", "All"],
  ["birthday", "Birthdays"],
  ["anniversary", "Work anniversaries"],
];

function PastTable({ awards }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-ui">
        <thead className="bg-surface-subtle text-label text-ink-label">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Period
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Award
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Employee
            </th>
          </tr>
        </thead>
        <tbody>
          {awards.map((a) => (
            <tr key={a._id} className="border-t border-divider-row">
              <td className="px-3 py-2 text-ink">{a.periodLabel}</td>
              <td className="px-3 py-2 text-ink">{a.typeLabel}</td>
              <td className="px-3 py-2">
                <span className="flex min-w-0 items-center gap-2">
                  <Photo employee={a.employee} size={24} />
                  <span className="truncate text-ink">{a.employee?.name}</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Celebrations() {
  const { user } = useAuth();
  const manage = can(user, "award.manage");
  const [celebrations, reloadCelebrations] = useLoad(() => celebrationsApi.upcoming(), []);
  const [current, reloadCurrent] = useLoad(() => celebrationsApi.currentAwards(), []);
  const [past, reloadPast] = useLoad(() => celebrationsApi.pastAwards(5), []);
  const [wished, setWished] = useState(() => new Set());
  const [filter, setFilter] = useState("all");
  const [dialog, setDialog] = useState(null); // { kind: "give", type } | { kind: "edit", award } | { kind: "past" }
  const [allPast, setAllPast] = useState(null);
  const [message, setMessage] = useState("");

  const today = celebrations.data?.today;
  const items = (celebrations.data?.items || []).map((i) => (wished.has(`${i.employee._id}|${i.kind}`) ? { ...i, wished: true } : i));
  const todays = items.filter((i) => i.date === today);
  const coming = items.filter((i) => i.date > today && (filter === "all" || i.kind === filter));
  const awards = current.data?.awards || [];

  const onWished = useCallback((item) => setWished((s) => new Set(s).add(`${item.employee._id}|${item.kind}`)), []);
  const close = useCallback(() => setDialog(null), []);
  const saved = useCallback(
    (text) => {
      setDialog(null);
      setMessage(text);
      reloadCurrent();
      reloadPast();
    },
    [reloadCurrent, reloadPast]
  );
  const openPast = async () => {
    setDialog({ kind: "past" });
    setAllPast(null);
    try {
      setAllPast((await celebrationsApi.pastAwards(100)).awards || []);
    } catch (err) {
      setAllPast({ error: errMsg(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="page-title">Celebrations</h1>
        <p className="text-label text-ink-muted">Birthdays, work anniversaries and awards across the organisation.</p>
      </div>

      {message && (
        <p role="status" className="flex items-start justify-between gap-3 rounded-md border border-green-200 bg-green-50 p-2.5 text-label text-green-800">
          <span>{message}</span>
          <button type="button" className="underline" onClick={() => setMessage("")}>
            Dismiss
          </button>
        </p>
      )}

      <Section id="cel-today" title="Today" subtitle={today ? weekdayDate(today) : ""}>
        {celebrations.error ? (
          <Problem text={celebrations.error} />
        ) : celebrations.loading ? (
          <Skeleton label="Today" />
        ) : todays.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {todays.map((item) => (
              <TodayCard key={`${item.kind}-${item.employee._id}`} item={item} onWished={onWished} />
            ))}
          </ul>
        ) : (
          <p className="card p-4 text-ui text-ink-muted">No birthdays or work anniversaries today.</p>
        )}
      </Section>

      <Section id="cel-recognition" title="Recognition" subtitle="Current Employee of the Year, Month and Week">
        {current.error ? (
          <Problem text={current.error} />
        ) : current.loading ? (
          <Skeleton label="Recognition" />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ORDER.map((type) => {
              const award = awards.find((a) => a.type === type);
              const label = AWARD_TYPES.find(([key]) => key === type)[1];
              return award ? (
                <AwardCard key={type} award={award} manage={manage} onChange={(a) => setDialog({ kind: "edit", award: a })} />
              ) : (
                <NotGiven key={type} type={type} label={label} manage={manage} onGive={(t) => setDialog({ kind: "give", type: t })} />
              );
            })}
          </ul>
        )}
      </Section>

      <Section
        id="cel-coming"
        title="Coming up"
        subtitle="The next 7 days"
        right={
          <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={`rounded-full border px-3 py-1 text-label font-medium ${filter === key ? "border-accent bg-accent text-white" : "border-control bg-surface text-ink-label hover:border-control-hover"}`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {celebrations.error ? null : celebrations.loading ? (
          <Skeleton h="h-32" label="Coming up" />
        ) : coming.length ? (
          <ul className="card divide-y divide-divider-row">
            {coming.map((item) => (
              <li key={`${item.kind}-${item.employee._id}-${item.date}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 sm:flex-nowrap">
                <Photo employee={item.employee} size={36} />
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block truncate text-ui font-semibold text-ink" title={item.employee.name}>
                    {item.employee.name}
                    {item.self && <span className="ml-1 text-label font-normal text-ink-muted">(you)</span>}
                  </span>
                  {roleLine(item.employee) && <span className="block truncate text-label text-ink-muted">{roleLine(item.employee)}</span>}
                </span>
                <Tag kind={item.kind} />
                <span className="ml-auto shrink-0 text-right">
                  <span className="block text-label font-semibold text-ink">{inDaysLabel(item.date, today)}</span>
                  <span className="block text-label text-ink-muted">
                    {weekdayDate(item.date)}
                    {item.kind === "anniversary" ? ` · ${yearsText(item.years)}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card p-4 text-ui text-ink-muted">
            {filter === "birthday" ? "No birthdays in the next 7 days." : filter === "anniversary" ? "No work anniversaries in the next 7 days." : "Nothing in the next 7 days."}
          </p>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section
          id="cel-past"
          title="Past awards"
          right={
            (past.data?.total || 0) > (past.data?.awards || []).length && (
              <button type="button" className="btn-secondary btn-sm" onClick={openPast}>
                See all
              </button>
            )
          }
        >
          {past.error ? (
            <Problem text={past.error} />
          ) : past.loading ? (
            <Skeleton h="h-32" label="Past awards" />
          ) : past.data?.awards?.length ? (
            <div className="card">
              <PastTable awards={past.data.awards} />
            </div>
          ) : (
            <p className="card p-4 text-ui text-ink-muted">No past awards yet.</p>
          )}
        </Section>
        <aside className="card flex h-fit gap-3 p-4" aria-label="Privacy">
          <ShieldCheck size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <div className="space-y-1 text-label text-ink">
            <p className="font-semibold">Your privacy</p>
            <p>Birthdays show the day and month only, never the year or age.</p>
            <p>Anyone can hide their own birthday in Profile. Hidden birthdays are left out here and on the calendar.</p>
          </div>
        </aside>
      </div>

      {dialog?.kind === "give" && <AwardFormDialog initialType={dialog.type} onClose={close} onSaved={saved} />}
      {dialog?.kind === "edit" && <AwardFormDialog award={dialog.award} onClose={close} onSaved={saved} />}
      {dialog?.kind === "past" && (
        <Dialog
          title="Past awards"
          onClose={close}
          size="max-w-2xl"
          footer={
            <button type="button" className="btn-secondary" onClick={close}>
              Close
            </button>
          }
        >
          {!allPast ? (
            <div className="h-24 animate-pulse rounded bg-surface-subtle" aria-busy="true" aria-label="Past awards: loading" />
          ) : allPast.error ? (
            <Problem text={allPast.error} />
          ) : (
            <PastTable awards={allPast} />
          )}
        </Dialog>
      )}
      {/* reload after a failed first load */}
      {(celebrations.error || current.error || past.error) && (
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => {
            reloadCelebrations();
            reloadCurrent();
            reloadPast();
          }}
        >
          Try again
        </button>
      )}
    </div>
  );
}
