import { useCallback, useEffect, useState } from "react";
import { CircleAlert, Download, FileText, History, Loader2, MessageSquare, Paperclip, Pencil, RotateCcw, Trash2, UserPlus, Users, X } from "lucide-react";

import api from "../../api";
import { PRIORITIES, formatDate, formatDateTime, getEmployeeName, getErrorMessage, getUserName, istDate, isOverdue, priorityStyles, statusStyles } from "./taskUtils";
import { assignedByLabel, isAssigneeOf, isAssignerOf, isHelperOn } from "./taskAccess";
import { shrinkDocumentImage } from "../../utils/shrinkImage";

const ACTION_LABELS = {
  created: "Created",
  edited: "Edited",
  status_changed: "Status changed",
  progress_updated: "Progress updated",
  breakdown_updated: "Breakdown updated",
  reopened: "Reopened",
  helper_added: "Helper added",
  helper_removed: "Helper removed",
  comment_added: "Comment",
  attachment_added: "File added",
  attachment_removed: "File removed",
  deactivated: "Deactivated",
};

const inputClass = "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500";
const badge = "rounded-md px-2 py-0.5 text-[11px] font-semibold";
const MAX_FILE = 5 * 1024 * 1024;

function Section({ icon: Icon, title, children, action }) {
  return (
    <section className="space-y-2 border-t border-slate-100 pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
          <Icon size={15} className="text-slate-500" />
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

// One task: details, edit and reopen (the assigner), helpers, files,
// comments and history. perms from taskPermissions().
export default function TaskDetailDrawer({ taskId, perms, employees = [], onClose, onChanged }) {
  const [task, setTask] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [reopenReason, setReopenReason] = useState("");
  const [comment, setComment] = useState("");
  const [helperId, setHelperId] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/task-assignments/${taskId}`);
      setTask(data.assignment);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    let ignore = false;
    api
      .get(`/task-assignments/${taskId}`)
      .then(({ data }) => !ignore && setTask(data.assignment))
      .catch((err) => !ignore && setError(getErrorMessage(err)))
      .finally(() => !ignore && setLoading(false));
    return () => {
      ignore = true;
    };
  }, [taskId]);

  // Runs a change, reloads the task and tells the list.
  const act = async (call) => {
    try {
      setBusy(true);
      setError("");
      await call();
      await load();
      onChanged?.();
      return true;
    } catch (err) {
      setError(getErrorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const completed = task?.status === "Completed";
  const assigner = task && isAssignerOf(task, perms.userId);
  const participant = task && (isAssigneeOf(task, perms.userId) || isHelperOn(task, perms.userId) || assigner);
  const helperIds = new Set((task?.helpers || []).map((h) => String(h.employee?._id || h.employee)));
  const helperChoices = employees.filter((e) => !helperIds.has(String(e._id)) && String(e._id) !== String(task?.assignedTo?._id));

  const startEdit = () => {
    setForm({
      title: task.title || "",
      description: task.description || "",
      priority: task.priority || "Medium",
      startDate: task.startDate || istDate(task.createdAt),
      dueDate: istDate(task.dueDate),
      assignerRemarks: task.assignerRemarks || "",
    });
    setEditing(true);
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return setError("Task title is required.");
    if (form.startDate > form.dueDate) return setError("The start date can't be after the due date.");
    const ok = await act(() => api.patch(`/task-assignments/${taskId}`, { ...form, title: form.title.trim() }));
    if (ok) setEditing(false);
  };

  const reopen = async () => {
    if (reopenReason.trim().length < 5) return setError("Give a reason of at least 5 characters.");
    const ok = await act(() => api.patch(`/task-assignments/${taskId}/reopen`, { reason: reopenReason.trim() }));
    if (ok) setReopenReason("");
  };

  const addComment = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    const ok = await act(() => api.post(`/task-assignments/${taskId}/comments`, { text: comment.trim() }));
    if (ok) setComment("");
  };

  const upload = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    const file = await shrinkDocumentImage(picked); // photos: 2000 px; PDFs unchanged
    if (file.size > MAX_FILE) return setError("The file is too large. The maximum is 5 MB.");
    const body = new FormData();
    body.append("file", file);
    await act(() => api.post(`/task-assignments/${taskId}/attachments`, body));
  };

  const download = async (attachment) => {
    try {
      const { data } = await api.get(`/task-assignments/${taskId}/attachments/${attachment._id}`, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-sm" onClick={onClose}>
      <aside
        role="dialog"
        aria-label="Task details"
        className="flex h-full w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-slate-800">{task?.title || "Task"}</h2>
            {task && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className={`${badge} ${statusStyles[task.status] || statusStyles.Pending}`}>{task.status}</span>
                <span className={`${badge} ${priorityStyles[task.priority] || priorityStyles.Medium}`}>{task.priority}</span>
                {isOverdue(task) && <span className={`${badge} bg-red-100 text-red-700`}>Overdue</span>}
                <span className={`${badge} bg-slate-100 text-slate-600`}>{assignedByLabel(task)}</span>
              </div>
            )}
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <CircleAlert size={18} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading && (
            <div className="flex justify-center py-10">
              <Loader2 size={28} className="animate-spin text-blue-600" />
            </div>
          )}

          {task && !editing && (
            <div className="space-y-3">
              <p className="whitespace-pre-wrap text-sm text-slate-600">{task.description || "No description."}</p>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-slate-500">Assigned to</dt>
                  <dd className="font-semibold text-slate-800">{getEmployeeName(task.assignedTo)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Assigned by</dt>
                  <dd className="font-semibold text-slate-800">{getUserName(task.assignedBy)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Start</dt>
                  <dd className="font-semibold text-slate-800">{task.startDate ? formatDate(task.startDate) : "Not set"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Due</dt>
                  <dd className={`font-semibold ${isOverdue(task) ? "text-red-600" : "text-slate-800"}`}>{formatDate(task.dueDate)}</dd>
                </div>
              </dl>
              <p className="text-sm text-slate-600">Progress: <span className="font-semibold">{task.progress ?? 0}%</span></p>
              {task.employeeRemarks && <p className="text-sm italic text-slate-600">Assignee: {task.employeeRemarks}</p>}
              {task.assignerRemarks && <p className="text-sm italic text-slate-600">Assigner: {task.assignerRemarks}</p>}

              {assigner && !completed && (
                <button onClick={startEdit} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  <Pencil size={13} />
                  Edit task
                </button>
              )}

              {assigner && completed && (
                <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <label htmlFor="reopen-reason" className="text-xs font-semibold text-amber-800">
                    Reopen this task (back to In Progress)
                  </label>
                  <input id="reopen-reason" value={reopenReason} maxLength={500} onChange={(e) => setReopenReason(e.target.value)} placeholder="Why it needs more work" className={inputClass} />
                  <button disabled={busy} onClick={reopen} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60">
                    <RotateCcw size={13} />
                    Reopen
                  </button>
                </div>
              )}
              {!assigner && completed && <p className="text-xs text-slate-500">Completed. Only whoever assigned it can reopen it.</p>}
            </div>
          )}

          {task && editing && form && (
            <form onSubmit={saveEdit} className="space-y-3 rounded-lg border border-slate-200 p-3">
              <label className="block text-xs font-semibold text-slate-600">
                Title
                <input value={form.title} maxLength={150} onChange={(e) => setForm({ ...form, title: e.target.value })} className={`${inputClass} mt-1`} />
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                Description
                <textarea rows={3} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={`${inputClass} mt-1 resize-none`} />
              </label>
              <div className="grid grid-cols-3 gap-2">
                <label className="block text-xs font-semibold text-slate-600">
                  Priority
                  <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={`${inputClass} mt-1 bg-white`}>
                    {PRIORITIES.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-600">
                  Start
                  <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className={`${inputClass} mt-1`} />
                </label>
                <label className="block text-xs font-semibold text-slate-600">
                  Due
                  <input type="date" value={form.dueDate} min={form.startDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={`${inputClass} mt-1`} />
                </label>
              </div>
              <label className="block text-xs font-semibold text-slate-600">
                Your remarks
                <textarea rows={2} maxLength={1000} value={form.assignerRemarks} onChange={(e) => setForm({ ...form, assignerRemarks: e.target.value })} className={`${inputClass} mt-1 resize-none`} />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditing(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">
                  Cancel
                </button>
                <button disabled={busy} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                  Save
                </button>
              </div>
            </form>
          )}

          {task && (
            <Section icon={Users} title="Helpers">
              {(task.helpers || []).length === 0 && <p className="text-sm text-slate-500">No helpers.</p>}
              <ul className="space-y-1">
                {(task.helpers || []).map((h) => (
                  <li key={String(h.employee?._id || h.employee)} className="flex items-center justify-between gap-2 text-sm text-slate-700">
                    <span>{getEmployeeName(h.employee)}</span>
                    {assigner && !completed && (
                      <button
                        disabled={busy}
                        onClick={() => act(() => api.delete(`/task-assignments/${taskId}/helpers/${h.employee?._id || h.employee}`))}
                        className="text-xs font-semibold text-red-600 hover:text-red-800"
                      >
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {assigner && !completed && perms.canAssignOthers && helperChoices.length > 0 && (
                <div className="flex gap-2">
                  <select aria-label="Add a helper" value={helperId} onChange={(e) => setHelperId(e.target.value)} className={`${inputClass} bg-white`}>
                    <option value="">Add a helper...</option>
                    {helperChoices.map((e) => (
                      <option key={e._id} value={e._id}>
                        {getEmployeeName(e)}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={!helperId || busy}
                    onClick={async () => {
                      if (await act(() => api.post(`/task-assignments/${taskId}/helpers`, { employeeId: helperId }))) setHelperId("");
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <UserPlus size={13} />
                    Add
                  </button>
                </div>
              )}
            </Section>
          )}

          {task && (
            <Section
              icon={Paperclip}
              title="Files"
              action={
                participant &&
                !completed && (
                  <label className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    Add file
                    <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="sr-only" onChange={upload} disabled={busy} />
                  </label>
                )
              }
            >
              {(task.attachments || []).length === 0 && <p className="text-sm text-slate-500">No files. JPG, PNG, WEBP or PDF, up to 5 MB.</p>}
              <ul className="space-y-1">
                {(task.attachments || []).map((file) => (
                  <li key={file._id} className="flex items-center justify-between gap-2 text-sm">
                    <button onClick={() => download(file)} className="flex min-w-0 items-center gap-1.5 text-blue-700 hover:underline">
                      <FileText size={14} className="shrink-0" />
                      <span className="truncate">{file.originalName}</span>
                      <Download size={12} className="shrink-0" />
                    </button>
                    <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                      {getUserName(file.uploadedBy)} · {formatDate(file.uploadedAt)}
                      {!completed && String(file.uploadedBy?._id || file.uploadedBy) === perms.userId && (
                        <button aria-label={`Remove ${file.originalName}`} disabled={busy} onClick={() => act(() => api.delete(`/task-assignments/${taskId}/attachments/${file._id}`))} className="text-red-600 hover:text-red-800">
                          <Trash2 size={13} />
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {task && (
            <Section icon={MessageSquare} title="Comments">
              <ul className="space-y-2">
                {(task.comments || []).map((c) => (
                  <li key={c._id} className="rounded-lg bg-slate-50 p-2.5">
                    <p className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-700">{getUserName(c.author)}</span> · {formatDateTime(c.createdAt)}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{c.text}</p>
                  </li>
                ))}
              </ul>
              {(task.comments || []).length === 0 && <p className="text-sm text-slate-500">No comments yet.</p>}
              <form onSubmit={addComment} className="flex gap-2">
                <input aria-label="Comment" value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment" className={inputClass} />
                <button disabled={busy || !comment.trim()} className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                  Send
                </button>
              </form>
            </Section>
          )}

          {task && (
            <Section icon={History} title="History">
              <ol className="space-y-1.5">
                {[...(task.activityHistory || [])].reverse().map((h) => (
                  <li key={h._id} className="text-xs text-slate-600">
                    <span className="text-slate-400">{formatDateTime(h.createdAt)}</span> ·{" "}
                    <span className="font-semibold text-slate-700">{ACTION_LABELS[h.action] || h.action}</span>
                    {h.actorUser && <> by {getUserName(h.actorUser)}</>}
                    {h.details && <> · {h.details}</>}
                  </li>
                ))}
              </ol>
            </Section>
          )}
        </div>
      </aside>
    </div>
  );
}
