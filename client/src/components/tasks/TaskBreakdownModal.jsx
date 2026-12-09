import { useRef, useState } from "react";
import { X, Plus, Loader2, CircleAlert, ListChecks } from "lucide-react";

import api from "../../api";
import { getErrorMessage } from "./taskUtils";
import BreakdownSummary from "./breakdown/BreakdownSummary";
import StepCard from "./breakdown/StepCard";
import {
  normalizeStep,
  serializeStep,
  validateSteps,
  toLocalISO,
} from "./breakdown/breakdownUtils";

// canPlan: add and change steps (the assignee or a helper, their manager,
// HR). canRemark: leave a manager remark (a reviewer, not on their own
// task). A manager or HR can do both. helpRequests: this task's help
// requests, offered for linking to a step.
export default function TaskBreakdownModal({
  task,
  canPlan,
  canRemark,
  helpRequests = [],
  onClose,
  onUpdated,
}) {
  const keyCounter = useRef(0);
  const nextKey = () => {
    keyCounter.current += 1;
    return `new-${Date.now()}-${keyCounter.current}`;
  };

  const [steps, setSteps] = useState(() =>
    (task.breakdown || []).map((s) => normalizeStep(s, nextKey()))
  );
  const [expanded, setExpanded] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [remarkSaving, setRemarkSaving] = useState({});
  const [remarkSaved, setRemarkSaved] = useState({});

  const taskLocked = task.status === "Completed";
  const canEdit = canPlan && !taskLocked;
  const canReview = canRemark;

  // ---------- step editing ----------

  const updateStep = (key, patch) => {
    setSteps((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
    setDirty(true);
  };

  const addStep = () => {
    const last = steps[steps.length - 1];
    const key = nextKey();

    const newStep = normalizeStep(
      {
        date: last?.date || toLocalISO(),
        startTime: last?.endTime || "09:00",
        endTime: "",
        status: "Incomplete",
      },
      key
    );

    setSteps((prev) => [...prev, newStep]);
    setExpanded((prev) => ({ ...prev, [key]: true }));
    setDirty(true);
    setError("");
  };

  const removeStep = (step) => {
    if (!window.confirm("Remove this step from the breakdown?")) return;
    setSteps((prev) => prev.filter((s) => s.key !== step.key));
    setDirty(true);
  };

  const moveStep = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;

    setSteps((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
    setDirty(true);
  };

  const toggleOpen = (key) =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  // ---------- save breakdown (employee) ----------

  const handleSave = async () => {
    const message = validateSteps(steps);

    if (message) {
      setError(message);
      return;
    }

    try {
      setSaving(true);
      setError("");

      const response = await api.put(`/task-assignments/${task._id}/breakdown`, {
        steps: steps.map(serializeStep),
      });

      const saved =
        response.data?.breakdown ||
        response.data?.data?.breakdown ||
        response.data?.assignment?.breakdown ||
        response.data?.data?.assignment?.breakdown;

      onUpdated(
        task._id,
        saved || steps.map(serializeStep),
        "Work breakdown saved successfully!"
      );

      setDirty(false);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // ---------- save manager remark (manager / admin) ----------

  const handleRemarkChange = (step, value) => {
    updateStep(step.key, { managerRemark: value });
    setRemarkSaved((prev) => ({ ...prev, [step.key]: false }));
  };

  const handleSaveRemark = async (step) => {
    if (!step._id) return;

    try {
      setRemarkSaving((prev) => ({ ...prev, [step.key]: true }));
      setRemarkSaved((prev) => ({ ...prev, [step.key]: false }));
      setError("");

      const remark = step.managerRemark.trim();

      const response = await api.patch(
        `/task-assignments/${task._id}/breakdown/${step._id}/manager-remark`,
        { managerRemark: remark }
      );

      const now = new Date().toISOString();
      // The saved breakdown (with who wrote the remark), when returned.
      const saved = response.data?.breakdown;
      const savedStep = saved?.find((s) => String(s._id) === String(step._id));

      updateStep(step.key, {
        managerRemarkAt: savedStep?.managerRemarkAt || now,
        managerRemarkBy: savedStep?.managerRemarkBy || step.managerRemarkBy,
      });
      // Step edits that aren't saved yet stay marked as unsaved.
      if (!canEdit) setDirty(false);

      onUpdated(
        task._id,
        saved ||
          (task.breakdown || []).map((s) =>
            s._id === step._id
              ? { ...s, managerRemark: remark, managerRemarkAt: now }
              : s
          )
      );

      setRemarkSaved((prev) => ({ ...prev, [step.key]: true }));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setRemarkSaving((prev) => ({ ...prev, [step.key]: false }));
    }
  };

  const requestClose = () => {
    if (dirty && canEdit && !window.confirm("You have unsaved changes. Close anyway?")) {
      return;
    }
    onClose();
  };

  // ---------- render ----------

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* HEADER */}

        <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="rounded-xl bg-blue-100 p-2 text-blue-700">
                <ListChecks size={20} />
              </div>
              <h2 className="text-lg font-bold text-slate-800">
                Daily Activity Report
              </h2>
            </div>

            <p className="mt-2 break-words text-sm font-semibold text-slate-700">
              {task.title}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {canEdit && canReview
                ? "Plan this task's steps, and leave a remark on any saved step."
                : canEdit
                ? "Break this task into steps and schedule when you will work on each one."
                : canReview
                ? "Review the employee's plan and leave a remark on any step."
                : "This task is completed, so the breakdown is read-only."}
            </p>
          </div>

          <button
            onClick={requestClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={20} />
          </button>
        </div>

        <BreakdownSummary steps={steps} />

        {/* BODY */}

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <CircleAlert size={18} className="mt-0.5 shrink-0" />
              <span className="flex-1">{error}</span>
              <button onClick={() => setError("")}>
                <X size={16} />
              </button>
            </div>
          )}

          {steps.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 px-5 py-14 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                <ListChecks size={26} />
              </div>
              <h3 className="mt-3 text-base font-semibold text-slate-800">
                No steps added yet
              </h3>
              <p className="mt-1 text-sm text-slate-500">
                {canEdit
                  ? "Add the first step to plan how you will complete this task."
                  : "The employee has not planned this task yet."}
              </p>

              {canEdit && (
                <button
                  onClick={addStep}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  <Plus size={16} />
                  Add first step
                </button>
              )}
            </div>
          ) : (
            <ol className="space-y-4">
              {steps.map((step, index) => (
                <StepCard
                  key={step.key}
                  step={step}
                  index={index}
                  total={steps.length}
                  open={Boolean(expanded[step.key])}
                  taskDueDate={task.dueDate}
                  canEdit={canEdit}
                  canReview={canReview}
                  helpOptions={helpRequests}
                  remarkSaving={Boolean(remarkSaving[step.key])}
                  remarkSaved={Boolean(remarkSaved[step.key])}
                  onToggle={() => toggleOpen(step.key)}
                  onChange={(patch) => updateStep(step.key, patch)}
                  onMove={(direction) => moveStep(index, direction)}
                  onRemove={() => removeStep(step)}
                  onRemarkChange={(value) => handleRemarkChange(step, value)}
                  onSaveRemark={() => handleSaveRemark(step)}
                />
              ))}
            </ol>
          )}
        </div>

        {/* FOOTER */}

        <div className="flex flex-col-reverse gap-3 border-t border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {canEdit && steps.length > 0 && (
              <button
                type="button"
                onClick={addStep}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50 sm:w-auto"
              >
                <Plus size={16} />
                Add step
              </button>
            )}
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            <button
              type="button"
              onClick={requestClose}
              className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              {canEdit ? "Cancel" : "Close"}
            </button>

            {canEdit && (
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving && <Loader2 size={16} className="animate-spin" />}
                Save breakdown
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
