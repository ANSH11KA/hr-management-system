// One performance review: progress, facts, the self-assessment, the
// evaluation, HR's review, goals, improvement plan and history. Each
// form is shown only to whoever may act now (perfAccess.reviewActions);
// the server checks again.
import { useEffect, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import api, { errMsg } from "../../api";
import FactsPanel from "./FactsPanel";
import RatingsInput from "./RatingsInput";
import { HISTORY_LABELS, STAGES, STATUS_TONE, employeeName, mapToRatings, ratingsToMap, reviewActions } from "./perfAccess";

const field = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500";
const button = "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60";
const when = (value) => (value ? new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

function Stepper({ status }) {
  const at = STAGES.indexOf(status);
  return (
    <ol className="flex flex-wrap gap-2 text-xs">
      {STAGES.map((stage, index) => (
        <li
          key={stage}
          className={`rounded-full px-3 py-1 font-semibold ${
            status === "Cancelled" ? "bg-slate-100 text-slate-400" : index < at || status === "Completed" ? "bg-emerald-100 text-emerald-700" : index === at ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-500"
          }`}
        >
          {stage}
        </li>
      ))}
    </ol>
  );
}

function Section({ title, children, note }) {
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-4">
      <div>
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
        {note && <p className="text-xs text-slate-500">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Text({ label, value }) {
  if (!value) return null;
  return (
    <p className="text-sm text-slate-700">
      <span className="font-semibold">{label}:</span> {value}
    </p>
  );
}

// --------------------------------------------------
// Self-assessment
// --------------------------------------------------
function SelfForm({ review, criteria, previous, onSaved }) {
  const self = review.selfAssessment || {};
  const [ratings, setRatings] = useState(() => ratingsToMap(self.ratings));
  const [achievements, setAchievements] = useState(self.achievements || "");
  const [challenges, setChallenges] = useState(self.challenges || "");
  const [goalNotes, setGoalNotes] = useState(() => Object.fromEntries((self.goalNotes || []).map((g) => [String(g.goal), g.note])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (submit) => {
    setBusy(true);
    setError("");
    try {
      const res = await api.patch(`/performance/reviews/${review._id}/self`, {
        ratings: mapToRatings(ratings),
        achievements,
        challenges,
        goalNotes: (previous?.goals || []).map((g) => ({ goal: g._id, title: g.title, note: goalNotes[String(g._id)] || "" })),
        submit,
      });
      onSaved(res.data?.message);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Your self-assessment" note="Rate yourself on each criterion. Your manager sees it once you submit.">
      <RatingsInput criteria={criteria} value={ratings} onChange={setRatings} />
      <textarea className={field} rows={3} maxLength={3000} placeholder="What went well, what you achieved" value={achievements} onChange={(e) => setAchievements(e.target.value)} />
      <textarea className={field} rows={2} maxLength={3000} placeholder="Challenges you faced" value={challenges} onChange={(e) => setChallenges(e.target.value)} />
      {(previous?.goals || []).length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-slate-700">Goals from {previous.periodKey}</p>
          {previous.goals.map((goal) => (
            <div key={goal._id}>
              <p className="text-sm text-slate-600">{goal.title}</p>
              <input
                className={field}
                maxLength={1000}
                placeholder="How did it go?"
                value={goalNotes[String(goal._id)] || ""}
                onChange={(e) => setGoalNotes((notes) => ({ ...notes, [String(goal._id)]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={() => save(false)} className={`${button} border border-slate-200 text-slate-700`}>
          Save draft
        </button>
        <button type="button" disabled={busy} onClick={() => save(true)} className={`${button} bg-indigo-600 text-white`}>
          Submit
        </button>
      </div>
    </Section>
  );
}

// --------------------------------------------------
// Evaluation (manager, or HR as a fallback)
// --------------------------------------------------
const emptyGoal = () => ({ title: "", description: "", targetDate: "", status: "Not Started" });

function EvaluationForm({ review, criteria, onSaved }) {
  const evaluation = review.managerEvaluation || {};
  const plan = review.improvementPlan || {};
  const [ratings, setRatings] = useState(() => ratingsToMap(evaluation.ratings));
  const [overall, setOverall] = useState(evaluation.overallRating || "");
  const [comments, setComments] = useState(evaluation.comments || "");
  const [strengths, setStrengths] = useState(evaluation.strengths || "");
  const [areas, setAreas] = useState(evaluation.improvementAreas || "");
  const [goals, setGoals] = useState(() => (review.goals || []).map((g) => ({ _id: g._id, title: g.title, description: g.description || "", targetDate: g.targetDate || "", status: g.status })));
  const [needsPlan, setNeedsPlan] = useState(Boolean(plan.required));
  const [planFields, setPlanFields] = useState({ areas: plan.areas || "", actions: plan.actions || "", startDate: plan.startDate || "", endDate: plan.endDate || "" });
  const [skipNote, setSkipNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const beforeSelf = review.status === "Self Assessment";

  const rated = mapToRatings(ratings);
  const average = rated.length ? Math.round((rated.reduce((s, r) => s + r.rating, 0) / rated.length) * 10) / 10 : null;

  const save = async (submit) => {
    setBusy(true);
    setError("");
    try {
      const res = await api.patch(`/performance/reviews/${review._id}/evaluation`, {
        ratings: rated,
        overallRating: overall === "" ? null : Number(overall),
        comments,
        strengths,
        improvementAreas: areas,
        goals: goals.filter((g) => g.title.trim()).map((g) => ({ ...g, targetDate: g.targetDate || null })),
        improvementPlan: needsPlan ? { ...planFields, startDate: planFields.startDate || null, endDate: planFields.endDate || null } : plan.required ? null : undefined,
        ...(beforeSelf ? { skipSelf: true, skipNote } : {}),
        submit,
      });
      onSaved(res.data?.message);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const setGoal = (index, patch) => setGoals((list) => list.map((g, i) => (i === index ? { ...g, ...patch } : g)));

  return (
    <Section title="Evaluation" note="Rate each criterion 1-5. The average is shown; you set the overall rating.">
      {beforeSelf && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          The employee hasn&apos;t submitted the self-assessment. To evaluate without it, give the reason:
          <input className={`${field} mt-2`} maxLength={1000} value={skipNote} onChange={(e) => setSkipNote(e.target.value)} placeholder="e.g. On leave for most of the period" />
        </div>
      )}
      <RatingsInput criteria={criteria} value={ratings} onChange={setRatings} compare={ratingsToMap(review.selfAssessment?.ratings)} />
      <div className="flex flex-wrap items-center gap-4">
        <p className="text-sm text-slate-600">
          Average: <strong>{average ?? "-"}</strong>
        </p>
        <label className="text-sm font-semibold text-slate-700">
          Overall rating{" "}
          <select className="ml-2 rounded-lg border border-slate-300 px-2 py-1.5" value={overall} onChange={(e) => setOverall(e.target.value)}>
            <option value="">-</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <textarea className={field} rows={3} maxLength={3000} placeholder="Comments" value={comments} onChange={(e) => setComments(e.target.value)} />
      <div className="grid gap-2 sm:grid-cols-2">
        <textarea className={field} rows={2} maxLength={2000} placeholder="Strengths" value={strengths} onChange={(e) => setStrengths(e.target.value)} />
        <textarea className={field} rows={2} maxLength={2000} placeholder="Areas to improve" value={areas} onChange={(e) => setAreas(e.target.value)} />
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold text-slate-700">Goals for the next period</p>
        {goals.map((goal, index) => (
          <div key={goal._id || `new-${index}`} className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem_auto]">
            <input className={field} maxLength={200} placeholder="Goal" value={goal.title} onChange={(e) => setGoal(index, { title: e.target.value })} />
            <input type="date" className={field} value={goal.targetDate} onChange={(e) => setGoal(index, { targetDate: e.target.value })} aria-label="Target date" />
            <select className={field} value={goal.status} onChange={(e) => setGoal(index, { status: e.target.value })} aria-label="Goal status">
              {["Not Started", "In Progress", "Achieved", "Missed"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button type="button" onClick={() => setGoals((list) => list.filter((_, i) => i !== index))} className="text-slate-400 hover:text-red-600" aria-label="Remove goal">
              <X size={18} />
            </button>
          </div>
        ))}
        {goals.length < 10 && (
          <button type="button" onClick={() => setGoals((list) => [...list, emptyGoal()])} className="text-sm font-semibold text-indigo-600">
            + Add goal
          </button>
        )}
      </div>

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={needsPlan} onChange={(e) => setNeedsPlan(e.target.checked)} />
          Improvement plan
        </label>
        {needsPlan && (
          <div className="grid gap-2 sm:grid-cols-2">
            <textarea className={field} rows={2} maxLength={2000} placeholder="Areas" value={planFields.areas} onChange={(e) => setPlanFields((p) => ({ ...p, areas: e.target.value }))} />
            <textarea className={field} rows={2} maxLength={2000} placeholder="Actions" value={planFields.actions} onChange={(e) => setPlanFields((p) => ({ ...p, actions: e.target.value }))} />
            <input type="date" className={field} value={planFields.startDate} onChange={(e) => setPlanFields((p) => ({ ...p, startDate: e.target.value }))} aria-label="Plan start" />
            <input type="date" className={field} value={planFields.endDate} onChange={(e) => setPlanFields((p) => ({ ...p, endDate: e.target.value }))} aria-label="Plan end" />
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={() => save(false)} className={`${button} border border-slate-200 text-slate-700`}>
          Save draft
        </button>
        <button type="button" disabled={busy} onClick={() => save(true)} className={`${button} bg-indigo-600 text-white`}>
          Submit for HR review
        </button>
      </div>
    </Section>
  );
}

// --------------------------------------------------
// HR review, cancel, plan status
// --------------------------------------------------
function HrForm({ review, onSaved }) {
  const [finalRating, setFinalRating] = useState(review.managerEvaluation?.overallRating || "");
  const [comments, setComments] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const decide = async (decision) => {
    setBusy(true);
    setError("");
    try {
      const res = await api.patch(`/performance/reviews/${review._id}/hr`, { decision, finalRating: finalRating === "" ? null : Number(finalRating), comments });
      onSaved(res.data?.message);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="HR review" note="Complete the review with the final rating, or return it to the evaluator with what to change.">
      <label className="text-sm font-semibold text-slate-700">
        Final rating{" "}
        <select className="ml-2 rounded-lg border border-slate-300 px-2 py-1.5" value={finalRating} onChange={(e) => setFinalRating(e.target.value)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <textarea className={field} rows={2} maxLength={3000} placeholder="Comments (needed to return)" value={comments} onChange={(e) => setComments(e.target.value)} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={() => decide("return")} className={`${button} border border-slate-200 text-slate-700`}>
          Return to evaluator
        </button>
        <button type="button" disabled={busy} onClick={() => decide("complete")} className={`${button} bg-emerald-600 text-white`}>
          <Check size={16} /> Complete
        </button>
      </div>
    </Section>
  );
}

function SmallAction({ label, placeholder, run, options }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [choice, setChoice] = useState(options?.[0] || "");
  const [error, setError] = useState("");
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm font-semibold text-slate-600 hover:text-indigo-600">
        {label}
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options && (
        <select className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm" value={choice} onChange={(e) => setChoice(e.target.value)}>
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      )}
      <input className="min-w-[14rem] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder={placeholder} />
      <button
        type="button"
        onClick={() =>
          run({ note, choice }).catch((err) => {
            setError(errMsg(err));
          })
        }
        className={`${button} bg-slate-800 text-white`}
      >
        {label}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="text-sm text-slate-500">
        Close
      </button>
      {error && <p className="w-full text-sm text-red-600">{error}</p>}
    </div>
  );
}

// --------------------------------------------------
// The review
// --------------------------------------------------
export default function ReviewDetail({ id, perms, onChanged }) {
  const [reloadKey, setReloadKey] = useState(1);
  const [state, setState] = useState({ key: "", data: null, error: "" });
  const [message, setMessage] = useState("");
  const loadKey = `${id}:${reloadKey}`;
  const loading = state.key !== loadKey;

  useEffect(() => {
    let ignore = false;
    api
      .get(`/performance/reviews/${id}`)
      .then((res) => !ignore && setState({ key: loadKey, data: res.data, error: "" }))
      .catch((err) => !ignore && setState({ key: loadKey, data: null, error: errMsg(err) }));
    return () => {
      ignore = true;
    };
  }, [id, loadKey]);

  const saved = (text) => {
    setMessage(text || "Saved.");
    setReloadKey((k) => k + 1);
    onChanged?.();
  };

  if (loading && !state.data) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
        <RefreshCw size={16} className="animate-spin" /> Loading review...
      </div>
    );
  }
  if (state.error) return <p className="p-6 text-sm text-red-600">{state.error}</p>;

  const { review, criteria = [], previous, facts, finalising } = state.data;
  const actions = reviewActions(review, perms, finalising);
  const self = review.selfAssessment || {};
  const evaluation = review.managerEvaluation || {};
  const plan = review.improvementPlan || {};
  const formKey = `${review._id}:${review.updatedAt}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-800">
            {actions.own ? "Your review" : employeeName(review.employee)} · {review.periodKey}
          </h2>
          <p className="text-xs text-slate-500">
            {review.periodFrom} to {review.periodTo}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_TONE[review.status] || ""}`}>{review.status}</span>
      </div>
      <Stepper status={review.status} />
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      {review.status === "Cancelled" && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">Cancelled: {review.cancelReason}</p>}
      {finalising?.needsFinaliser && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          <span className="font-semibold">Waiting for a finaliser.</span> {finalising.message}
          {actions.hrReview && !perms.isHr && " You hold this permission, so you can complete it below."}
        </p>
      )}

      <FactsPanel facts={facts} />

      {previous?.goals?.length > 0 && !actions.selfAssess && (
        <Section title={`Goals set in ${previous.periodKey}`}>
          <ul className="space-y-1 text-sm text-slate-700">
            {previous.goals.map((goal) => (
              <li key={goal._id}>
                {goal.title} <span className="text-xs text-slate-400">({goal.status})</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {actions.selfAssess ? (
        <SelfForm key={formKey} review={review} criteria={criteria} previous={previous} onSaved={saved} />
      ) : (
        (self.submittedAt || self.skipped) && (
          <Section title="Self-assessment" note={self.skipped ? `Not done: ${self.skippedNote}` : `Submitted ${when(self.submittedAt)}`}>
            {self.ratings?.length > 0 && <RatingsInput criteria={criteria} value={ratingsToMap(self.ratings)} />}
            <Text label="Achievements" value={self.achievements} />
            <Text label="Challenges" value={self.challenges} />
            {(self.goalNotes || []).filter((g) => g.note).map((g) => (
              <Text key={String(g.goal)} label={g.title || "Goal"} value={g.note} />
            ))}
          </Section>
        )
      )}

      {actions.evaluate ? (
        <EvaluationForm key={formKey} review={review} criteria={criteria} onSaved={saved} />
      ) : evaluation.hidden ? (
        <Section title="Evaluation" note="Your manager has submitted the evaluation. You'll see it once HR completes the review." />
      ) : (
        evaluation.submittedAt && (
          <Section title="Evaluation" note={`By ${evaluation.by?.name || "the evaluator"}${evaluation.viaFallback ? " (HR, in place of the manager)" : ""}, ${when(evaluation.submittedAt)}`}>
            <RatingsInput criteria={criteria} value={ratingsToMap(evaluation.ratings)} />
            <p className="text-sm text-slate-700">
              Average <strong>{evaluation.averageRating ?? "-"}</strong> · Overall <strong>{evaluation.overallRating ?? "-"}</strong>/5
            </p>
            <Text label="Comments" value={evaluation.comments} />
            <Text label="Strengths" value={evaluation.strengths} />
            <Text label="Areas to improve" value={evaluation.improvementAreas} />
          </Section>
        )
      )}

      {actions.hrReview && <HrForm key={formKey} review={review} onSaved={saved} />}
      {review.hrReview?.decision && (
        <Section title="HR review" note={`${review.hrReview.decision === "completed" ? "Completed" : "Returned"} by ${review.hrReview.by?.name || "HR"}${review.hrReview.viaFinaliser ? " (as finaliser)" : ""}, ${when(review.hrReview.at)}`}>
          <Text label="Comments" value={review.hrReview.comments} />
        </Section>
      )}

      {review.status === "Completed" && (
        <Section title="Result">
          <p className="text-2xl font-bold text-slate-800">{review.finalRating ?? "-"}/5</p>
          {(review.goals || []).length > 0 && (
            <div>
              <p className="text-sm font-semibold text-slate-700">Goals for the next period</p>
              <ul className="list-disc pl-5 text-sm text-slate-700">
                {review.goals.map((g) => (
                  <li key={g._id}>
                    {g.title}
                    {g.targetDate ? ` (by ${g.targetDate})` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>
      )}

      {plan.required && !actions.evaluate && (
        <Section title="Improvement plan" note={`${plan.status || "Active"}${plan.startDate ? ` · ${plan.startDate} to ${plan.endDate || "?"}` : ""}`}>
          <Text label="Areas" value={plan.areas} />
          <Text label="Actions" value={plan.actions} />
          {actions.plan && (
            <SmallAction
              label="Update plan"
              placeholder="Note (optional)"
              options={["Active", "Completed", "Cancelled"]}
              run={async ({ note, choice }) => saved((await api.patch(`/performance/reviews/${review._id}/plan`, { status: choice, note })).data?.message)}
            />
          )}
        </Section>
      )}

      {actions.cancel && (
        <SmallAction
          label="Cancel review"
          placeholder="Reason (required)"
          run={async ({ note }) => saved((await api.patch(`/performance/reviews/${review._id}/cancel`, { reason: note })).data?.message)}
        />
      )}

      <Section title="History">
        <ol className="space-y-1 text-sm">
          {(review.history || []).map((entry) => (
            <li key={entry._id} className="text-slate-600">
              <span className="font-semibold text-slate-700">{HISTORY_LABELS[entry.action === "completed" && entry.viaFinaliser ? "completed_finaliser" : entry.action] || entry.action}</span>
              {entry.by?.name ? ` by ${entry.by.name}` : ""}
              {entry.viaFallback ? " (HR, in place of the manager)" : ""} · {when(entry.at)}
              {entry.note ? <span className="block text-xs text-slate-500">{entry.note}</span> : null}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
