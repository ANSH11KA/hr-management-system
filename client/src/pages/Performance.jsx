// Performance reviews: one's own, the team's, the organisation's, and the
// report. Tabs follow permissions (components/performance/perfAccess.js);
// ?review=<id> opens a review (notification links).
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Award, RefreshCw, X } from "lucide-react";
import api, { errMsg } from "../api";
import { useAuth } from "../hooks/useAuth";
import ReviewDetail from "../components/performance/ReviewDetail";
import OpenReviews from "../components/performance/OpenReviews";
import PerformanceReport from "../components/performance/PerformanceReport";
import { STATUS_TONE, employeeName, perfPermissions, reviewActions } from "../components/performance/perfAccess";

const STATUSES = ["Self Assessment", "Manager Evaluation", "HR Review", "Completed", "Cancelled"];

function ReviewList({ view, perms, status, reloadKey, onPick }) {
  const key = `${view}:${status}:${reloadKey}`;
  const [state, setState] = useState({ key: "", reviews: [], error: "" });
  const loading = state.key !== key;

  useEffect(() => {
    let ignore = false;
    const params = { ...(view === "all" ? {} : { view }), ...(status ? { status } : {}) };
    api
      .get("/performance/reviews", { params })
      .then((res) => !ignore && setState({ key, reviews: res.data?.reviews || [], error: "" }))
      .catch((err) => !ignore && setState({ key, reviews: [], error: errMsg(err) }));
    return () => {
      ignore = true;
    };
  }, [key, view, status]);

  if (state.error) return <p className="text-sm text-red-600">{state.error}</p>;
  if (loading && !state.reviews.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <RefreshCw size={16} className="animate-spin" /> Loading reviews...
      </p>
    );
  }
  if (!state.reviews.length) return <p className="rounded-xl bg-white p-8 text-center text-sm text-slate-500">No reviews here.</p>;

  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
      {state.reviews.map((review) => {
        const actions = reviewActions(review, perms);
        const waiting = actions.selfAssess || actions.evaluate || actions.hrReview;
        return (
          <li key={review._id}>
            <button type="button" onClick={() => onPick(review._id)} className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50">
              <div>
                <p className="text-sm font-semibold text-slate-800">
                  {actions.own ? "My review" : employeeName(review.employee)} · {review.periodKey}
                </p>
                <p className="text-xs text-slate-500">{review.employee?.department || ""}</p>
              </div>
              <div className="flex items-center gap-2">
                {waiting && <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">Your turn</span>}
                {review.finalRating ? <span className="text-sm font-bold text-slate-700">{review.finalRating}/5</span> : null}
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_TONE[review.status] || ""}`}>{review.status}</span>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function Performance() {
  const { user } = useAuth();
  const perms = perfPermissions(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get("review");

  const tabs = [
    perms.canReadOwn && ["mine", "My reviews"],
    perms.canReadTeam && ["team", "My team"],
    perms.isHr && ["all", "All reviews"],
    perms.canFinalise && ["finalise", "To finalise"],
    perms.canReport && ["report", "Report"],
  ].filter(Boolean);
  const [tab, setTab] = useState(tabs.find(([key]) => key === "team")?.[0] || tabs[0]?.[0] || "mine");
  const [status, setStatus] = useState("");
  const [reloadKey, setReloadKey] = useState(1);

  const pick = (id) => setSearchParams(id ? { review: id } : {});
  const reload = () => setReloadKey((k) => k + 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Award className="text-indigo-600" size={25} />
            <h1 className="text-2xl font-bold text-slate-800">Performance Reviews</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">Self-assessment, then the manager&apos;s evaluation, then HR&apos;s review.</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${tab === key ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {openId && (
        <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex justify-end">
            <button type="button" onClick={() => pick(null)} className="text-slate-400 hover:text-slate-700" aria-label="Close review">
              <X size={20} />
            </button>
          </div>
          <ReviewDetail id={openId} perms={perms} onChanged={reload} />
        </div>
      )}

      {tab === "report" ? (
        <PerformanceReport onOpenReview={pick} />
      ) : (
        <>
          {(tab === "team" || tab === "all") && perms.canEvaluate && <OpenReviews perms={perms} onOpened={reload} />}
          <div className="flex items-center gap-2">
            <label className="text-sm text-slate-600" htmlFor="perf-status">
              Status
            </label>
            <select id="perf-status" className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <ReviewList view={tab} perms={perms} status={status} reloadKey={reloadKey} onPick={pick} />
        </>
      )}
    </div>
  );
}
