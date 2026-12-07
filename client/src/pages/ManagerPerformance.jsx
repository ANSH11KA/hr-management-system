// Earlier daily ratings of the manager's team, read-only. Daily rating
// entry is retired: reviews now go through the review cycle
// (/performance).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Award, RefreshCw, Users, CalendarDays, AlertCircle } from "lucide-react";
import api from "../api";

const getEmployeeName = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.middleName, employee?.personal?.lastName].filter(Boolean).join(" ") || "Employee";

const formatDate = (date) => {
  if (!date) return "-";
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

export default function ManagerPerformance() {
  const [data, setData] = useState({ key: 0, employees: [], reviews: [], error: "" });
  const [reloadKey, setReloadKey] = useState(1);
  const [employeeId, setEmployeeId] = useState("");
  const loading = data.key !== reloadKey;

  useEffect(() => {
    let ignore = false;
    Promise.all([api.get("/performance/manager/team"), api.get("/performance/manager/team-reviews")])
      .then(([team, reviews]) => {
        if (!ignore) setData({ key: reloadKey, employees: team.data?.employees || [], reviews: reviews.data?.reviews || [], error: "" });
      })
      .catch((err) => {
        if (!ignore) setData({ key: reloadKey, employees: [], reviews: [], error: err.response?.data?.message || "Unable to load your team's earlier ratings." });
      });
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  const { employees, reviews, error } = data;
  const selectedId = employees.some((employee) => employee._id === employeeId) ? employeeId : employees[0]?._id || "";
  const selectedReviews = reviews.filter((review) => review.employee?._id === selectedId).sort((a, b) => b.periodKey.localeCompare(a.periodKey));
  const averageRating = selectedReviews.length ? (selectedReviews.reduce((sum, item) => sum + item.rating, 0) / selectedReviews.length).toFixed(1) : "-";

  if (loading) {
    return (
      <div className="flex min-h-64 items-center justify-center gap-3 text-slate-500">
        <RefreshCw className="animate-spin" size={20} />
        Loading earlier ratings...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Award className="text-indigo-600" size={25} />
            <h1 className="text-2xl font-bold text-slate-800">Earlier Daily Ratings</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">Daily ratings given before performance reviews replaced them. Read-only.</p>
        </div>
        <button
          type="button"
          onClick={() => setReloadKey((key) => key + 1)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <p className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-800">
        Daily ratings are no longer entered. Evaluate your team in{" "}
        <Link to="/performance" className="font-semibold underline">
          Performance Reviews
        </Link>
        .
      </p>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={19} className="shrink-0" />
          {error}
        </div>
      )}

      {employees.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Users className="mx-auto text-slate-300" size={40} />
          <h2 className="mt-4 font-semibold text-slate-800">No team members found</h2>
        </div>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">Employee</label>
              <select
                value={selectedId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              >
                {employees.map((employee) => (
                  <option key={employee._id} value={employee._id}>
                    {getEmployeeName(employee)} ({employee.employeeId})
                  </option>
                ))}
              </select>
            </div>
            <p className="text-sm text-slate-500">
              {selectedReviews.length} rating(s) · average <strong className="text-slate-800">{averageRating}</strong>
              {averageRating !== "-" && "/10"}
            </p>
          </div>

          {selectedReviews.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">No daily ratings for this employee.</p>
          ) : (
            <div className="space-y-4">
              {selectedReviews.map((review) => (
                <div key={review._id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                      <CalendarDays size={17} />
                      {formatDate(review.periodKey)}
                    </div>
                    <span className="rounded-lg bg-indigo-50 px-3 py-1.5 text-sm font-bold text-indigo-700">{review.rating}/10</span>
                  </div>
                  <p className="mt-4 text-sm leading-6 text-slate-700">{review.reasoning}</p>
                  {review.strengths && (
                    <p className="mt-3 text-sm text-emerald-700">
                      <strong>Strengths:</strong> {review.strengths}
                    </p>
                  )}
                  {review.improvementAreas && (
                    <p className="mt-2 text-sm text-amber-700">
                      <strong>Improvement:</strong> {review.improvementAreas}
                    </p>
                  )}
                  {review.actionPlan && (
                    <p className="mt-2 text-sm text-slate-600">
                      <strong>Action plan:</strong> {review.actionPlan}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
