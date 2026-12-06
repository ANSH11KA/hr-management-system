import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Wallet } from "lucide-react";

import api, { errMsg } from "../../api";

const fmtDays = (value) => {
  const n = Number(value || 0);
  return `${n} day${n === 1 ? "" : "s"}`;
};

// The signed-in employee's leave balances (GET /leave-balances/me).
export default function LeaveBalanceCards({ reloadKey = 0 }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let ignore = false;
    api
      .get("/leave-balances/me", { params: { limit: 1 } })
      .then(({ data: result }) => {
        if (!ignore) {
          setData(result);
          setError("");
        }
      })
      .catch((err) => !ignore && setError(errMsg(err)));
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  return (
    <section className="rounded-2xl border border-indigo-100 bg-indigo-50 p-4 sm:p-5" aria-labelledby="leave-balance-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-indigo-600">
            <Wallet size={18} aria-hidden="true" />
          </span>
          <h3 id="leave-balance-title" className="font-bold text-indigo-900">
            My leave balance
          </h3>
        </div>
        <Link to="/leave-balances" className="text-xs font-semibold text-indigo-700 hover:underline">
          View ledger
        </Link>
      </div>

      {error && <p className="mt-3 text-sm text-rose-700">{error}</p>}
      {!data && !error && <p className="mt-3 text-sm text-indigo-700">Loading…</p>}

      {data && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {data.balances.map((item) => (
              <div key={item.code} className="rounded-xl bg-white px-3 py-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{item.name}</p>
                <p className={`mt-0.5 text-lg font-bold ${item.balance < 0 ? "text-rose-600" : "text-slate-900"}`}>{fmtDays(item.balance)}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-indigo-800">
            Earned leave: 1 day on the 1st of every month, carried forward without limit. Comp-off: 0.5 or 1 day for working a
            weekly off or holiday. Sick leave and unpaid leave are loss of pay, and paid days beyond your balance become loss
            of pay. Weekly offs and holidays inside a leave are not counted.
          </p>
        </>
      )}
    </section>
  );
}
