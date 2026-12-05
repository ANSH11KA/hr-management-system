import { AsyncLocalStorage } from "node:async_hooks";

// Opt-in request profiler: DB_PROFILE=1 logs, for every /api request, the
// total time, the MongoDB commands it ran (count, collection, duration) and
// the time spent in named steps (profileStep). For development: it adds a
// log block per request. Uses the driver's command monitoring, so it sees
// every query, including the ones mongoose runs for populate().
//
//   [db-profile] GET /api/organization/companies/:id 200 · 412 ms · 9 queries (388 ms in DB, 4 round trips deep)
//     step getCompanyResponse.company        96 ms  1 query
//     ...
//     (middleware)  users.find 51 ms, roles.find 48 ms, ...

export const DB_PROFILE = process.env.DB_PROFILE === "1";

const storage = new AsyncLocalStorage();
const started = new Map(); // driver requestId -> { store, step, name, collection, at }

const now = () => Number(process.hrtime.bigint() / 1000n) / 1000; // ms

// Call once after mongoose.connect() (the client is created by then).
// The connection must be opened with { monitorCommands: true }.
export const attachDbProfiler = (client) => {
  if (!DB_PROFILE) return;
  client.on("commandStarted", (event) => {
    const store = storage.getStore();
    if (!store) return;
    started.set(event.requestId, {
      store,
      step: store.step,
      name: event.commandName,
      collection: event.command?.[event.commandName],
      at: now() - store.start,
    });
  });
  const finish = (event) => {
    const entry = started.get(event.requestId);
    if (!entry) return;
    started.delete(event.requestId);
    entry.store.queries.push({
      step: entry.step,
      name: entry.name,
      collection: typeof entry.collection === "string" ? entry.collection : "",
      at: entry.at,
      ms: event.duration,
      failed: Boolean(event.failure),
    });
  };
  client.on("commandSucceeded", finish);
  client.on("commandFailed", finish);
};

// Round trips that had to wait for each other: queries that overlap in
// time count as one level.
const depthOf = (queries) => {
  let depth = 0;
  let end = -Infinity;
  for (const query of [...queries].sort((a, b) => a.at - b.at)) {
    if (query.at >= end) depth += 1;
    end = Math.max(end, query.at + query.ms);
  }
  return depth;
};

const round = (ms) => Math.round(ms);

const report = (store, req, res) => {
  const total = now() - store.start;
  const { queries, steps } = store;
  const dbTime = queries.reduce((sum, query) => sum + query.ms, 0);
  const route = `${req.baseUrl || ""}${req.route?.path || req.path}`;
  const lines = [
    `[db-profile] ${req.method} ${route} ${res.statusCode} · ${round(total)} ms · ${queries.length} quer${queries.length === 1 ? "y" : "ies"} (${round(dbTime)} ms in DB, ${depthOf(queries)} round trips deep)`,
  ];
  for (const step of steps) {
    const own = queries.filter((query) => query.step === step.name || query.step?.startsWith(`${step.name}.`));
    lines.push(`  step ${step.name.padEnd(36)} ${String(round(step.ms)).padStart(5)} ms  ${own.length} quer${own.length === 1 ? "y" : "ies"}`);
  }
  const byStep = new Map();
  for (const query of queries) {
    const key = query.step || "(middleware)";
    if (!byStep.has(key)) byStep.set(key, []);
    byStep.get(key).push(`${query.collection || "?"}.${query.name} ${round(query.ms)} ms${query.failed ? " FAILED" : ""}`);
  }
  for (const [step, list] of byStep) lines.push(`  ${step}: ${list.join(", ")}`);
  console.log(lines.join("\n"));
};

// Express middleware: one profile per request.
export const dbProfileMiddleware = (req, res, next) => {
  if (!DB_PROFILE) return next();
  const store = { start: now(), step: undefined, queries: [], steps: [] };
  res.on("finish", () => report(store, req, res));
  storage.run(store, next);
};

// Times `fn` as a named step of the current request profile. No-op (just
// calls fn) when profiling is off or outside a request.
export const profileStep = async (name, fn) => {
  const store = storage.getStore();
  if (!DB_PROFILE || !store) return fn();
  const fullName = store.step ? `${store.step}.${name}` : name;
  const begin = now();
  try {
    // Await inside run(): a mongoose Query only executes when awaited, and
    // its commands must see this step's context.
    return await storage.run({ ...store, step: fullName }, async () => await fn());
  } finally {
    store.steps.push({ name: fullName, ms: now() - begin });
  }
};
