import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Archive, CheckCircle2, Eye, Megaphone, Pencil, Plus, RefreshCw, Search, Send, Star, X } from "lucide-react";

import api, { errMsg } from "../api";
import AudiencePicker from "../components/policies/AudiencePicker";
import AnnouncementDetailPanel from "../components/announcements/AnnouncementDetailPanel";
import { ANNOUNCEMENT_AUDIENCE_KEYS, audienceSummary, normaliseAudience, useAudienceOptions } from "../components/policies/audience";
import { formatDateTime, toDateInput } from "../components/policies/policyFiles";

// Company, HR, Department, Business unit, Location. The last three must
// name at least one in the audience.
const TYPES = ["Company", "HR", "Department", "Business unit", "Location"];
const TYPE_NEEDS = { Department: "departments", "Business unit": "businessUnits", Location: "locations" };
const PRIORITIES = ["Normal", "High", "Urgent"];
const STATES = ["Draft", "Scheduled", "Live", "Expired", "Archived"];
const STATE_STYLE = {
  Draft: "bg-amber-100 text-amber-700",
  Scheduled: "bg-sky-100 text-sky-700",
  Live: "bg-green-100 text-green-700",
  Expired: "bg-gray-100 text-gray-600",
  Archived: "bg-gray-100 text-gray-500",
};

const emptyAudience = normaliseAudience({}, ANNOUNCEMENT_AUDIENCE_KEYS);
const emptyForm = { title: "", description: "", type: "Company", priority: "Normal", important: false, publishAt: "", expiresAt: "", status: "Draft", audience: emptyAudience };
const inputClass = "w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

export default function Announcements() {
  const audienceOptions = useAudienceOptions();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [editing, setEditing] = useState(null); // null: closed; {}: new; announcement: edit
  const [form, setForm] = useState(emptyForm);
  const [detailId, setDetailId] = useState(null);

  const load = async () => {
    try {
      setLoading(true);
      const { data } = await api.get("/announcements");
      setItems(Array.isArray(data?.announcements) ? data.announcements : []);
      setError("");
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api
      .get("/announcements")
      .then(({ data }) => setItems(Array.isArray(data?.announcements) ? data.announcements : []))
      .catch((err) => setError(errMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  const counts = useMemo(() => Object.fromEntries(STATES.map((s) => [s, items.filter((a) => a.state === s).length])), [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (a) =>
        (!q || [a.title, a.description].some((v) => v?.toLowerCase().includes(q))) &&
        (stateFilter === "All" || a.state === stateFilter) &&
        (typeFilter === "All" || a.type === typeFilter)
    );
  }, [items, search, stateFilter, typeFilter]);

  const openForm = (a = null) => {
    setEditing(a || {});
    setForm(
      a
        ? {
            title: a.title || "",
            description: a.description || "",
            type: a.type || "HR",
            priority: a.priority || "Normal",
            important: Boolean(a.important),
            publishAt: toDateInput(a.publishAt),
            expiresAt: toDateInput(a.expiresAt),
            status: a.status,
            audience: normaliseAudience(a.audience, ANNOUNCEMENT_AUDIENCE_KEYS),
          }
        : emptyForm
    );
    setDetailId(null);
    setError("");
    setSuccess("");
  };

  const change = (e) => {
    const { name, value, type, checked } = e.target;
    setForm((prev) => ({ ...prev, [name]: type === "checkbox" ? checked : value }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (!form.title.trim() || !form.description.trim()) return setError("Please enter a title and the announcement text.");
    const need = TYPE_NEEDS[form.type];
    if (need && !form.audience[need].length) return setError(`A ${form.type} announcement needs at least one ${form.type.toLowerCase()} ticked in the audience.`);
    if (form.publishAt && form.expiresAt && form.expiresAt < form.publishAt) return setError("The expiry date must be on or after the publish date.");

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      type: form.type,
      priority: form.priority,
      important: form.important,
      publishAt: form.publishAt || null,
      expiresAt: form.expiresAt || null,
      audience: form.audience,
    };
    try {
      setSaving(true);
      if (editing?._id) {
        await api.put(`/announcements/${editing._id}`, payload);
        setSuccess("Announcement updated.");
      } else {
        await api.post("/announcements", { ...payload, status: form.status });
        setSuccess(form.status === "Published" ? "Announcement published." : "Draft saved.");
      }
      setEditing(null);
      await load();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const act = async (a, run, message) => {
    try {
      setBusy(a._id);
      setError("");
      setSuccess("");
      await run();
      setSuccess(message);
      await load();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy("");
    }
  };

  const publish = (a) => {
    const when = a.publishAt && new Date(a.publishAt) > new Date() ? ` It goes live on ${formatDateTime(a.publishAt)}.` : "";
    if (!window.confirm(`Publish "${a.title}"?${when}${a.important ? " Everyone in its audience will be notified." : ""}`)) return;
    act(a, () => api.post(`/announcements/${a._id}/publish`), "Announcement published.");
  };

  const archive = (a) => {
    const reason = window.prompt(`Archive "${a.title}"? It will no longer be shown. Reason (optional):`, "");
    if (reason === null) return;
    act(a, () => api.patch(`/announcements/${a._id}/archive`, { reason }), "Announcement archived.");
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-indigo-100 p-2.5 text-indigo-700">
            <Megaphone size={23} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Announcements</h1>
            <p className="text-sm text-gray-500">Publish to everyone or to a company, business unit, department or location, and see who has read them.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          <button onClick={() => openForm()} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">
            <Plus size={18} /> New Announcement
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={19} className="mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
          <button onClick={() => setError("")} aria-label="Dismiss">
            <X size={18} />
          </button>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-3 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">
          <CheckCircle2 size={19} /> {success}
          <button onClick={() => setSuccess("")} className="ml-auto" aria-label="Dismiss">
            <X size={18} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {STATES.map((s) => (
          <button
            key={s}
            onClick={() => setStateFilter(stateFilter === s ? "All" : s)}
            className={`rounded-xl border bg-white p-4 text-left shadow-sm ${stateFilter === s ? "border-indigo-400 ring-2 ring-indigo-100" : "border-gray-200"}`}
          >
            <p className="text-sm text-gray-500">{s}</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">{counts[s] || 0}</p>
          </button>
        ))}
      </div>

      {editing && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
            <h2 className="text-lg font-semibold text-gray-900">{editing._id ? "Edit Announcement" : "New Announcement"}</h2>
            <button onClick={() => !saving && setEditing(null)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
              <X size={20} />
            </button>
          </div>
          <form onSubmit={submit} className="space-y-5 p-5">
            <div className="grid gap-5 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="mb-2 block text-sm font-medium text-gray-700">
                  Title <span className="text-red-500">*</span>
                </label>
                <input name="title" value={form.title} onChange={change} maxLength={150} required className={inputClass} />
              </div>
              <div className="md:col-span-2">
                <label className="mb-2 block text-sm font-medium text-gray-700">
                  Announcement <span className="text-red-500">*</span>
                </label>
                <textarea name="description" value={form.description} onChange={change} rows={6} maxLength={10000} required className={inputClass} />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">Type</label>
                <select name="type" value={form.type} onChange={change} className={inputClass}>
                  {TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">Priority</label>
                <select name="priority" value={form.priority} onChange={change} className={inputClass}>
                  {PRIORITIES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">Publish date (empty: as soon as it is published)</label>
                <input type="date" name="publishAt" value={form.publishAt} onChange={change} className={inputClass} />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">Expiry date (shown until the end of that day)</label>
                <input type="date" name="expiresAt" value={form.expiresAt} onChange={change} className={inputClass} />
              </div>
              <label className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 md:col-span-2">
                <input type="checkbox" name="important" checked={form.important} onChange={change} className="mt-1" />
                <span>
                  <b>Important.</b> Shown first, and everyone in the audience gets a notification (in the app, and by email if they keep it on) when it goes
                  live.
                </span>
              </label>
              {!editing._id && (
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">Save as</label>
                  <select name="status" value={form.status} onChange={change} className={inputClass}>
                    <option value="Draft">Draft</option>
                    <option value="Published">Published</option>
                  </select>
                </div>
              )}
              <div className="md:col-span-2">
                <label className="mb-2 block text-sm font-medium text-gray-700">Audience</label>
                <AudiencePicker value={form.audience} onChange={(audience) => setForm((prev) => ({ ...prev, audience }))} options={audienceOptions} keys={ANNOUNCEMENT_AUDIENCE_KEYS} />
              </div>
            </div>
            <div className="flex justify-end gap-3 border-t border-gray-200 pt-5">
              <button type="button" onClick={() => setEditing(null)} disabled={saving} className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                {saving ? <RefreshCw size={16} className="animate-spin" /> : <CheckCircle2 size={17} />}
                {editing._id ? "Update" : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}

      {detailId && <AnnouncementDetailPanel key={detailId} announcementId={detailId} onClose={() => setDetailId(null)} />}

      <div className="grid gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:grid-cols-3">
        <div className="relative md:col-span-2">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search announcements..." className="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-indigo-500" />
        </div>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm">
          <option value="All">All types</option>
          {TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
            <RefreshCw size={19} className="animate-spin" /> Loading announcements...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-500">No announcements found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-5 py-3">Announcement</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">Audience</th>
                  <th className="px-5 py-3">Live</th>
                  <th className="px-5 py-3">State</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((a) => (
                  <tr key={a._id} className="hover:bg-gray-50/70">
                    <td className="max-w-[300px] px-5 py-4">
                      <p className="flex items-center gap-1.5 font-semibold text-gray-900">
                        {a.important && <Star size={14} className="shrink-0 fill-amber-400 text-amber-500" aria-label="Important" />}
                        <span className="truncate">{a.title}</span>
                      </p>
                      <p className="mt-1 truncate text-xs text-gray-500">{a.description}</p>
                    </td>
                    <td className="px-5 py-4 text-gray-600">{a.type}</td>
                    <td className="max-w-[220px] px-5 py-4 text-xs text-gray-600">{audienceSummary(a.audience, audienceOptions)}</td>
                    <td className="px-5 py-4 text-xs text-gray-600">
                      {a.publishAt ? formatDateTime(a.publishAt) : a.publishedAt ? formatDateTime(a.publishedAt) : "On publishing"}
                      <br />
                      <span className="text-gray-400">until {a.expiresAt ? formatDateTime(a.expiresAt) : "archived"}</span>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATE_STYLE[a.state] || STATE_STYLE.Draft}`}>{a.state}</span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-1">
                        {a.status !== "Archived" && <IconButton title="Edit" icon={Pencil} onClick={() => openForm(a)} />}
                        {a.status === "Draft" && <IconButton title="Publish" icon={Send} onClick={() => publish(a)} disabled={busy === a._id} tone="green" />}
                        <IconButton title="Who has read it, and history" icon={Eye} onClick={() => setDetailId(a._id)} />
                        {a.status !== "Archived" && <IconButton title="Archive" icon={Archive} onClick={() => archive(a)} disabled={busy === a._id} tone="red" />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const TONES = { indigo: "hover:bg-indigo-50 hover:text-indigo-700", green: "hover:bg-green-50 hover:text-green-700", red: "hover:bg-red-50 hover:text-red-600" };

function IconButton({ title, onClick, icon: Icon, disabled = false, tone = "indigo" }) {
  return (
    <button onClick={onClick} disabled={disabled} title={title} aria-label={title} className={`rounded-lg p-2 text-gray-500 disabled:opacity-50 ${TONES[tone]}`}>
      <Icon size={17} />
    </button>
  );
}
