import { useEffect, useState } from "react";

import api, { errMsg } from "../../api";

const days = (value) => {
  const n = Number(value || 0);
  return `${n} day${n === 1 ? "" : "s"}`;
};

// What a request would cost now (GET /leaves/preview): working days, paid
// days from the balance, and loss of pay. Approval uses the balance then.
export default function LeavePreview({ leaveType, startDate, endDate, dayType }) {
  const end = dayType === "HalfDay" ? startDate : endDate;
  const ready = Boolean(leaveType && startDate && end && end >= startDate);
  const key = ready ? `${leaveType}|${startDate}|${end}|${dayType}` : null;
  const [result, setResult] = useState({ key: null, data: null, error: "" });

  useEffect(() => {
    if (!key) return undefined;
    let ignore = false;
    const timer = setTimeout(() => {
      api
        .get("/leaves/preview", { params: { leaveType, startDate, endDate: end, dayType } })
        .then(({ data }) => !ignore && setResult({ key, data, error: "" }))
        .catch((error) => !ignore && setResult({ key, data: null, error: errMsg(error) }));
    }, 250);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [key, leaveType, startDate, end, dayType]);

  if (!key || result.key !== key) return null;
  if (result.error) return <p className="text-sm text-rose-700 sm:col-span-2 lg:col-span-3">{result.error}</p>;

  const { requestedDays, paid, balance, paidDays, lopDays } = result.data;
  return (
    <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 sm:col-span-2 lg:col-span-3" role="status">
      <strong>{days(requestedDays)}</strong> of leave (weekly offs and holidays not counted).{" "}
      {paid ? (
        <>
          Balance now {days(balance)}: <strong className="text-emerald-700">{days(paidDays)} paid</strong>
          {lopDays > 0 && (
            <>
              , <strong className="text-rose-700">{days(lopDays)} loss of pay</strong>
            </>
          )}
          .
        </>
      ) : (
        <strong className="text-rose-700">All {days(lopDays)} are loss of pay.</strong>
      )}
    </p>
  );
}
