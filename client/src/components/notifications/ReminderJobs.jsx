import { useEffect, useState } from "react";
import { Play, RefreshCw } from "lucide-react";

import api, { errMsg } from "../../api";
import { formatDateTime } from "../policies/policyFiles";

// Reminder jobs (notification.jobs.run): nothing runs them on a schedule
// yet, so HR runs one here. Each reminder goes out once, so running a job
// again sends only what is new.
export default function ReminderJobs() {
  const [jobs, setJobs] = useState([]);
  const [running, setRunning] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get("/notifications/jobs")
      .then(({ data }) => alive && setJobs(Array.isArray(data?.jobs) ? data.jobs : []))
      .catch((err) => alive && setError(errMsg(err)));
    return () => {
      alive = false;
    };
  }, [reload]);

  const run = async (job) => {
    try {
      setRunning(job.key);
      setError("");
      const { data } = await api.post(`/notifications/jobs/${job.key}/run`);
      setMessage(`${job.label}: ${data.message}`);
      setReload((n) => n + 1);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setRunning("");
    }
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-900">Reminder jobs</h2>
          <p className="text-xs text-gray-500">Not scheduled. Run one to send its reminders now; each reminder is sent only once.</p>
        </div>
        <button onClick={() => setReload((n) => n + 1)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Refresh">
          <RefreshCw size={16} />
        </button>
      </div>
      {message && <p className="mt-3 rounded-lg bg-green-50 p-2 text-sm text-green-700">{message}</p>}
      {error && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <ul className="mt-3 divide-y divide-gray-100">
        {jobs.map((job) => {
          const last = job.lastRuns?.[0];
          return (
            <li key={job.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900">{job.label}</p>
                <p className="text-xs text-gray-500">
                  {last
                    ? `Last run ${formatDateTime(last.startedAt)} by ${last.by?.name || "the system"}: ${
                        last.status === "done" ? `${last.result?.sent ?? 0} sent` : last.status === "failed" ? `failed (${last.error})` : "running"
                      }`
                    : "Never run"}
                </p>
              </div>
              <button
                onClick={() => run(job)}
                disabled={Boolean(running)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {running === job.key ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />} Run now
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
