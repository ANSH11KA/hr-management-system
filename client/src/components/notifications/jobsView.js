// Wording for the jobs page (ReminderJobs.jsx). Pure, tested in
// jobsView.test.js.

const time = (value) =>
  new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const who = (run) => (run.trigger === "auto" ? "automatically" : `by ${run.by || "someone"}`);

// One run as a line, and its tone.
export const runLine = (run) => {
  if (!run) return { text: "Never run", tone: "muted" };
  const when = `${time(run.startedAt)}, ${who(run)}`;
  if (run.status === "done") return { text: `${when}: ${run.summary || "done"}`, tone: "ok" };
  if (run.status === "failed") return { text: `${when}: failed. ${run.error || "Unknown error."}`, tone: "bad" };
  if (run.status === "interrupted") return { text: `${when}: stopped before it finished (the server restarted)`, tone: "bad" };
  return { text: `${when}: running`, tone: "muted" };
};

// Where an automatic job stands today.
export const todayLine = (job, automatic) => {
  if (!job.automatic) return "Runs only when you press Run now.";
  if (!automatic) return "Automatic runs are off on this server: use Run now.";
  if (job.today === "done") return "Done for today.";
  if (job.today === "failed") return "Failed today: tried again at the next hourly check.";
  if (job.today === "running") return "Running now.";
  return "Not run yet today: runs at the next check while the app is open.";
};

export const headerLine = (page) =>
  page?.automatic
    ? `The daily jobs run by themselves: when the server starts and every ${page.checkEveryMinutes || 60} minutes while it is awake, each once a day. A failed one is tried again at the next check.`
    : "Automatic runs are off on this server (they are on in production). Run a job with Run now.";
