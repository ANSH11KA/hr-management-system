import { useState } from "react";
import { Cake, Award, UserPlus, Trophy } from "lucide-react";
import { tones, fmtDate } from "./utils";
import { Avatar } from "./Avatar";

export function PeopleCard({ title, icon: Icon, tone, items = [], empty, sub }) {
  const t = tones[tone];
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${t.icon}`}><Icon size={16} /></span>
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      </div>
      {items.length === 0 ? (
        <p className="py-3 text-xs text-slate-400">{empty}</p>
      ) : (
        <ul className="space-y-2.5">
          {items.slice(0, 4).map((p, i) => (
            <li key={p._id || i} className="flex items-center gap-2.5">
              <Avatar name={p.name} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">{p.name}</p>
                <p className="truncate text-xs text-slate-500">{sub(p)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TopPerformerCard({ data = {} }) {
  const [period, setPeriod] = useState("month");
  const p = data[period];
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tones.amber.icon}`}><Trophy size={16} /></span>
          <h3 className="text-sm font-bold text-slate-900">Employee of the {period}</h3>
        </div>
        <div className="flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
          {["week", "month", "year"].map(k => (
            <button key={k} type="button" onClick={() => setPeriod(k)} className={`rounded-md px-2 py-1 capitalize ${period === k ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500"}`}>{k}</button>
          ))}
        </div>
      </div>
      {p ? (
        <div className="flex items-center gap-3">
          <Avatar name={p.name} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-800">{p.name}</p>
            <p className="truncate text-xs text-slate-500">{p.designation || p.department || "Team member"}</p>
          </div>
        </div>
      ) : (
        <p className="py-3 text-xs text-slate-400">Not announced for this {period} yet.</p>
      )}
    </section>
  );
}

export function PeopleCards({ d }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
      <PeopleCard title="Birthdays" icon={Cake} tone="violet" items={d.birthdays} empty="No birthdays coming up." sub={p => `${fmtDate(p.date)}${p.designation ? ` · ${p.designation}` : ""}`} />
      <PeopleCard title="Work anniversaries" icon={Award} tone="sky" items={d.anniversaries} empty="No anniversaries coming up." sub={p => `${p.years ? `${p.years} yr${p.years > 1 ? "s" : ""}` : "Anniversary"} · ${fmtDate(p.date)}`} />
      <PeopleCard title="New joinees" icon={UserPlus} tone="green" items={d.newJoinees} empty="No new joinees recently." sub={p => `${p.designation || "Joined"} · ${fmtDate(p.joinDate || p.date)}`} />
      <TopPerformerCard data={d.employeeOf} />
    </div>
  );
}