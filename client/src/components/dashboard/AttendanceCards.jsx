import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clock, Coffee, AlertTriangle } from "lucide-react";
import { MAX_LUNCH_MINUTES, tones, fmtTime, fmtDuration, liveLunch, liveWorking } from "./utils";

export function AttendanceCards({ att }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!att?.checkInAt || att?.checkOutAt) return;
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, [att?.checkInAt, att?.checkOutAt]);

  const lunchRunning = Boolean(att?.lunchOutAt) && !att?.lunchInAt;
  const work = liveWorking(att, now), lunch = liveLunch(att, now);
  const exceeded = Boolean(att?.lunchOverLimit) || (lunch !== null && lunch > MAX_LUNCH_MINUTES);
  const status = !att ? "Not Marked" : att.status === "Absent" ? "Absent" : att.status === "Half Day" ? "Half Day" : att.checkOutAt ? "Completed" : lunchRunning ? "On Lunch Break" : "Working";
  const tone = status === "Absent" ? "text-rose-600" : status === "Half Day" ? "text-amber-600" : status === "Not Marked" ? "text-slate-500" : "text-emerald-600";
  const Row = ({ k, v, cls = "text-slate-700" }) => <div className="flex justify-between gap-2"><span className="text-slate-500">{k}</span><span className={`font-semibold ${cls}`}>{v}</span></div>;

  return (
    <>
      <Link to="/attendance" className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm hover:border-indigo-300 hover:shadow-md">
        <div className="flex items-center justify-between"><div><p className="text-xs font-medium text-slate-500">Today's attendance</p><p className={`text-lg font-bold ${tone}`}>{status}</p></div><span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tones.indigo.icon}`}><Clock size={16} /></span></div>
        <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs">
          <Row k="Check in" v={fmtTime(att?.checkInAt)} />
          <Row k="Check out" v={fmtTime(att?.checkOutAt)} />
          <Row k="Working hours" v={work !== null ? fmtDuration(work) : "-"} />
          <Row k="Timing" v={!att?.checkInAt ? "Not checked in" : att.isLate ? "Late" : "On time"} cls={att?.isLate ? "text-rose-600" : "text-emerald-600"} />
        </div>
      </Link>
      <Link to="/attendance" className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm hover:border-indigo-300 hover:shadow-md">
        <div className="flex items-center justify-between"><div><p className="text-xs font-medium text-slate-500">Lunch break</p><p className="text-lg font-bold text-slate-900">{!att?.lunchOutAt ? "Not started" : lunchRunning ? "In progress" : "Completed"}</p></div><span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tones.sky.icon}`}><Coffee size={16} /></span></div>
        <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs">
          <Row k="Lunch out" v={fmtTime(att?.lunchOutAt)} />
          <Row k="Lunch in" v={fmtTime(att?.lunchInAt)} />
          <Row k="Duration" v={lunch !== null ? fmtDuration(lunch) : "-"} cls={exceeded ? "text-rose-600" : "text-slate-700"} />
          {exceeded && <p className="flex items-center gap-1 font-semibold text-rose-600"><AlertTriangle size={13} />Lunch exceeded 1 hour</p>}
        </div>
      </Link>
    </>
  );
}