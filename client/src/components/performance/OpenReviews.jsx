// Open reviews for a period: for one employee or for everyone in scope
// who has none yet. The period follows the company's cycle (the server
// says which when it doesn't match).
import { useEffect, useState } from "react";
import api, { errMsg } from "../../api";
import { employeeName, recentPeriods } from "./perfAccess";

export default function OpenReviews({ perms, onOpened }) {
  const [cycle, setCycle] = useState("monthly");
  const [period, setPeriod] = useState(() => recentPeriods("monthly", 2)[1]);
  const [employeeId, setEmployeeId] = useState("");
  const [people, setPeople] = useState({ key: "", list: [] });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ ok: "", error: "" });
  const source = perms.isHr ? "/performance/hr/employees" : "/performance/manager/team";

  useEffect(() => {
    let ignore = false;
    api
      .get(source)
      .then((res) => !ignore && setPeople({ key: source, list: res.data?.employees || [] }))
      .catch(() => !ignore && setPeople({ key: source, list: [] }));
    return () => {
      ignore = true;
    };
  }, [source]);

  const run = async (bulk) => {
    setBusy(true);
    setResult({ ok: "", error: "" });
    try {
      const res = bulk ? await api.post("/performance/reviews/bulk", { periodKey: period }) : await api.post("/performance/reviews", { employeeId, periodKey: period });
      const skipped = res.data?.skipped?.length ? ` ${res.data.skipped.length} skipped: ${res.data.skipped[0].reason}` : "";
      setResult({ ok: `${res.data?.message || "Opened."}${skipped}`, error: "" });
      onOpened?.();
    } catch (err) {
      setResult({ ok: "", error: errMsg(err) });
    } finally {
      setBusy(false);
    }
  };

  const changeCycle = (next) => {
    setCycle(next);
    setPeriod(recentPeriods(next, 2)[next === "monthly" ? 1 : 0]);
  };

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-bold text-slate-800">Open reviews</h3>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm text-slate-600">
          Cycle
          <select className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" value={cycle} onChange={(e) => changeCycle(e.target.value)}>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
          </select>
        </label>
        <label className="text-sm text-slate-600">
          Period
          <select className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {recentPeriods(cycle, 6).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-600">
          Employee
          <select className="mt-1 block max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">Choose...</option>
            {people.list.map((p) => (
              <option key={p._id} value={p._id}>
                {employeeName(p)} ({p.employeeId})
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={busy || !employeeId} onClick={() => run(false)} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          Open for this employee
        </button>
        <button type="button" disabled={busy} onClick={() => run(true)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">
          Open for everyone without one
        </button>
      </div>
      {result.ok && <p className="text-sm text-emerald-700">{result.ok}</p>}
      {result.error && <p className="text-sm text-red-600">{result.error}</p>}
    </section>
  );
}
