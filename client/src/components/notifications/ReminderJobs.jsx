import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Play, RefreshCw } from "lucide-react";

import api, { errMsg } from "../../api";
import { headerLine, runLine, todayLine } from "./jobsView";

const TONE = { ok: "text-gray-600", bad: "text-red-700", muted: "text-gray-500" };

// The jobs (notification.jobs.run). Daily jobs: the server runs them by
// itself in production (each once a day, a failed one again at the next
// hourly check). Reminder jobs: only by hand. Every job has Run now and is
// safe to run again.
export default function ReminderJobs() {
  const [page, setPage] = useState(null);
  const [running, setRunning] = useState("");
  const [message, setMessage] = useState(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get("/notifications/jobs")
      .then(({ data }) => alive && setPage(data || null))
      .catch((err) => alive && setError(errMsg(err)));
    return () => {
      alive = false;
    };
  }, [reload]);

  const run = async (job) => {
    try {
      setRunning(job.key);
      setError("");
      setMessage(null);
      const { data } = await api.post(`/notifications/jobs/${job.key}/run`);
      setMessage({ ok: data.status === "done", text: `${job.label}: ${data.message}` });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setRunning("");
      setReload((n) => n + 1);
    }
  };

  const jobs = Array.isArray(page?.jobs) ? page.jobs : [];
  const groups = [
    { title: "Daily jobs", list: jobs.filter((j) => j.automatic) },
    { title: "Reminder jobs", list: jobs.filter((j) => !j.automatic) },
  ];

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm" aria-labelledby="jobs-heading">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="jobs-heading" className="font-semibold text-gray-900">
            Jobs
          </h2>
          {page && <p className="text-xs text-gray-500">{headerLine(page)}</p>}
        </div>
        <button onClick={() => setReload((n) => n + 1)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Refresh">
          <RefreshCw size={16} />
        </button>
      </div>
      {message && (
        <p role="status" className={`mt-3 rounded-lg p-2 text-sm ${message.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
          {message.text}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {groups.map((group) =>
        group.list.length ? (
          <div key={group.title} className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{group.title}</h3>
            <ul className="mt-1 divide-y divide-gray-100">
              {group.list.map((job) => {
                const last = runLine(job.lastRuns?.[0]);
                const older = (job.lastRuns || []).slice(1);
                return (
                  <li key={job.key} className="py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-gray-900">{job.label}</p>
                        {job.description && <p className="text-xs text-gray-500">{job.description}</p>}
                        <p className="mt-1 text-xs text-gray-700">{todayLine(job, page?.automatic)}</p>
                        <p className={`text-xs ${TONE[last.tone]}`}>Last run: {last.text}</p>
                        {older.length > 0 && (
                          <details className="mt-1 text-xs text-gray-500">
                            <summary className="cursor-pointer select-none">Earlier runs</summary>
                            <ul className="mt-1 space-y-0.5">
                              {older.map((r) => {
                                const line = runLine(r);
                                return (
                                  <li key={r._id} className={TONE[line.tone]}>
                                    {line.text}
                                  </li>
                                );
                              })}
                            </ul>
                          </details>
                        )}
                      </div>
                      <button
                        onClick={() => run(job)}
                        disabled={Boolean(running)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {running === job.key ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />} Run now
                      </button>
                    </div>
                    {job.notice && (
                      <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                        <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <p>
                          {job.notice.text}{" "}
                          {job.notice.link && (
                            <Link to={job.notice.link} className="font-semibold underline">
                              {job.notice.linkText || "Open"}
                            </Link>
                          )}
                        </p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null
      )}
    </section>
  );
}
