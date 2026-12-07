import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  FileUp,
  Filter,
  History,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";

import api, { errMsg } from "../api";
import AudiencePicker from "../components/policies/AudiencePicker";
import { EMPTY_AUDIENCE, POLICY_AUDIENCE_KEYS, audienceSummary, normaliseAudience, useAudienceOptions } from "../components/policies/audience";
import PolicyDetailPanel from "../components/policies/PolicyDetailPanel";
import { formatDate, openPolicyDocument, toDateInput } from "../components/policies/policyFiles";

// New and edited policies use these; older ones may show a legacy category
// until edited.
const CATEGORIES = ["Attendance", "Leave", "WFH", "Code of Conduct", "Handbook", "Holiday", "Probation", "Payroll", "Exit", "Other"];
const LEGACY_CATEGORIES = ["HR Policies", "IT & Security"];

const emptyForm = { title: "", description: "", content: "", category: "Other", effectiveDate: "", status: "Draft", changeNote: "", audience: EMPTY_AUDIENCE };

const STATUS_STYLE = { Published: "bg-green-100 text-green-700", Draft: "bg-amber-100 text-amber-700", Archived: "bg-gray-100 text-gray-600" };

const inputClass = "w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-gray-100 disabled:text-gray-500";

// mode: "create" | "edit" | "version" (publish a new version)
export default function Policies() {
  const fileInputRef = useRef(null);
  const audienceOptions = useAudienceOptions();

  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");

  const [mode, setMode] = useState(null);
  const [current, setCurrent] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState(null);
  const [detailId, setDetailId] = useState(null);

  const loadPolicies = async () => {
    try {
      setLoading(true);
      setError("");
      const { data } = await api.get("/policies");
      setPolicies(Array.isArray(data?.policies) ? data.policies : []);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api
      .get("/policies")
      .then(({ data }) => setPolicies(Array.isArray(data?.policies) ? data.policies : []))
      .catch((err) => setError(errMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  const stats = useMemo(
    () => ({
      total: policies.length,
      published: policies.filter((p) => p.status === "Published").length,
      drafts: policies.filter((p) => p.status === "Draft").length,
      archived: policies.filter((p) => p.status === "Archived").length,
    }),
    [policies]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return policies.filter(
      (p) =>
        (!query || [p.title, p.description, p.category].some((v) => v?.toLowerCase().includes(query))) &&
        (categoryFilter === "All" || p.category === categoryFilter) &&
        (statusFilter === "All" || p.status === statusFilter)
    );
  }, [policies, search, categoryFilter, statusFilter]);

  const resetFile = () => {
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const openForm = (nextMode, policy = null) => {
    setMode(nextMode);
    setCurrent(policy);
    setForm(
      policy
        ? {
            title: policy.title || "",
            description: policy.description || "",
            content: policy.content || "",
            category: policy.category || "Other",
            effectiveDate: toDateInput(policy.effectiveDate),
            status: policy.status,
            changeNote: "",
            audience: normaliseAudience(policy.audience),
          }
        : emptyForm
    );
    resetFile();
    setError("");
    setSuccess("");
    setDetailId(null);
  };

  const closeForm = () => {
    if (saving) return;
    setMode(null);
    setCurrent(null);
    setForm(emptyForm);
    resetFile();
  };

  const change = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const pickFile = (e) => {
    const picked = e.target.files?.[0];
    if (!picked) return setFile(null);
    if (picked.type !== "application/pdf" || !picked.name.toLowerCase().endsWith(".pdf")) {
      setError("Please select a valid PDF file.");
      return resetFile();
    }
    if (picked.size > 5 * 1024 * 1024) {
      setError("PDF size must not exceed 5 MB.");
      return resetFile();
    }
    setError("");
    setFile(picked);
  };

  // A published policy keeps its text, document and effective date; they
  // change by publishing a new version.
  const textLocked = mode === "edit" && current?.status === "Published";

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (!form.title.trim()) return setError("Please enter a policy title.");
    if (!textLocked && !form.content.trim() && !file && !current?.attachment?.filePath) return setError("Please enter policy content or upload a PDF.");
    if (mode === "version" && !form.changeNote.trim()) return setError("Please say what changed in this version.");

    const data = new FormData();
    if (mode === "version") {
      data.append("changeNote", form.changeNote.trim());
      data.append("content", form.content.trim());
      data.append("effectiveDate", form.effectiveDate || "");
    } else {
      data.append("title", form.title.trim());
      data.append("description", form.description.trim());
      data.append("category", form.category);
      data.append("audience", JSON.stringify(form.audience));
      if (!textLocked) {
        data.append("content", form.content.trim());
        data.append("effectiveDate", form.effectiveDate || "");
      }
      if (mode === "create") data.append("status", form.status);
    }
    if (file && !textLocked) data.append("document", file);

    try {
      setSaving(true);
      if (mode === "create") await api.post("/policies", data);
      else if (mode === "edit") await api.put(`/policies/${current._id}`, data);
      else await api.post(`/policies/${current._id}/versions`, data);
      setSuccess(mode === "create" ? "Policy created." : mode === "edit" ? "Policy updated." : "New version published. Employees in the audience will be asked to acknowledge it.");
      setMode(null);
      setCurrent(null);
      resetFile();
      await loadPolicies();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const act = async (policy, run, message) => {
    try {
      setBusy(policy._id);
      setError("");
      setSuccess("");
      await run();
      setSuccess(message);
      await loadPolicies();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy("");
    }
  };

  const publish = (policy) => {
    if (!window.confirm(`Publish "${policy.title}"? Employees in its audience will be notified and asked to acknowledge it.`)) return;
    act(policy, () => api.post(`/policies/${policy._id}/publish`, {}), "Policy published.");
  };

  const archive = (policy) => {
    const reason = window.prompt(`Archive "${policy.title}"? Employees will no longer see it. Reason (optional):`, "");
    if (reason === null) return;
    act(policy, () => api.patch(`/policies/${policy._id}/archive`, { reason }), "Policy archived.");
  };

  const openDocument = async (policy, download) => {
    try {
      await openPolicyDocument(policy, { download });
    } catch (err) {
      setError(err.message);
    }
  };

  const categoryOptions = mode === "edit" && LEGACY_CATEGORIES.includes(current?.category) ? [current.category, ...CATEGORIES] : CATEGORIES;

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-indigo-100 p-2.5 text-indigo-700">
            <ShieldCheck size={23} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Company Policies</h1>
            <p className="text-sm text-gray-500">Draft, publish and version policies, and see who has acknowledged them.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={loadPolicies} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          <button onClick={() => openForm("create")} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700">
            <Plus size={18} /> Create Policy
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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ["Total Policies", stats.total, BookOpen, "bg-indigo-100 text-indigo-700"],
          ["Published", stats.published, ShieldCheck, "bg-green-100 text-green-700"],
          ["Drafts", stats.drafts, Clock, "bg-amber-100 text-amber-700"],
          ["Archived", stats.archived, Archive, "bg-gray-100 text-gray-600"],
        ].map(([label, value, Icon, color]) => (
          <div key={label} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-gray-500">{label}</p>
              <div className={`rounded-lg p-2 ${color}`}>
                <Icon size={19} />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      {mode && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">
                {mode === "create" ? "Create New Policy" : mode === "edit" ? "Edit Policy" : `New version of "${current?.title}"`}
              </h2>
              <p className="mt-1 text-sm text-gray-500">
                {mode === "version"
                  ? `Publishes version ${(current?.version || 0) + 1}. Employees in the audience are notified and asked to acknowledge it again.`
                  : textLocked
                    ? "This policy is published: its text, document and effective date change by publishing a new version."
                    : "Write the policy, attach a PDF, or both."}
              </p>
            </div>
            <button onClick={closeForm} disabled={saving} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
              <X size={20} />
            </button>
          </div>

          <form onSubmit={submit} className="space-y-5 p-5">
            <div className="grid gap-5 md:grid-cols-2">
              {mode !== "version" && (
                <>
                  <div className="md:col-span-2">
                    <label className="mb-2 block text-sm font-medium text-gray-700">
                      Policy Title <span className="text-red-500">*</span>
                    </label>
                    <input name="title" value={form.title} onChange={change} maxLength={180} required className={inputClass} placeholder="e.g. Work From Home Policy" />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-gray-700">Category</label>
                    <select name="category" value={form.category} onChange={change} className={inputClass}>
                      {categoryOptions.map((c) => (
                        <option key={c} value={c}>
                          {c}
                          {LEGACY_CATEGORIES.includes(c) ? " (old category)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  {mode === "create" && (
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700">Save as</label>
                      <select name="status" value={form.status} onChange={change} className={inputClass}>
                        <option value="Draft">Draft</option>
                        <option value="Published">Published (version 1)</option>
                      </select>
                    </div>
                  )}
                </>
              )}

              {mode === "version" && (
                <div className="md:col-span-2">
                  <label className="mb-2 block text-sm font-medium text-gray-700">
                    What changed <span className="text-red-500">*</span>
                  </label>
                  <textarea name="changeNote" value={form.changeNote} onChange={change} maxLength={1000} rows={2} className={inputClass} placeholder="e.g. WFH days raised from 2 to 3 a week" />
                </div>
              )}

              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">Effective Date</label>
                <input type="date" name="effectiveDate" value={form.effectiveDate} onChange={change} disabled={textLocked} className={inputClass} />
              </div>

              {mode !== "version" && (
                <div className="md:col-span-2">
                  <label className="mb-2 block text-sm font-medium text-gray-700">Short Description</label>
                  <textarea name="description" value={form.description} onChange={change} maxLength={500} rows={2} className={inputClass} placeholder="Briefly explain what this policy covers..." />
                  <p className="mt-1 text-right text-xs text-gray-400">{form.description.length}/500</p>
                </div>
              )}

              <div className="md:col-span-2">
                <label className="mb-2 block text-sm font-medium text-gray-700">Policy Content</label>
                <textarea name="content" value={form.content} onChange={change} rows={10} disabled={textLocked} className={`${inputClass} leading-6`} placeholder="Write the complete company policy here..." />
              </div>

              <div className="md:col-span-2">
                <label className="mb-2 block text-sm font-medium text-gray-700">{mode === "version" ? "New PDF (optional; otherwise the current one stays)" : "Attach Policy PDF"}</label>
                <div className={`rounded-xl border-2 border-dashed border-gray-300 p-5 ${textLocked ? "bg-gray-100 opacity-60" : "bg-gray-50"}`}>
                  <input ref={fileInputRef} type="file" accept=".pdf,application/pdf" onChange={pickFile} disabled={textLocked} className="hidden" id="policy-document" />
                  <label htmlFor="policy-document" className={`flex flex-col items-center gap-2 text-center ${textLocked ? "" : "cursor-pointer"}`}>
                    <div className="rounded-full bg-indigo-100 p-3 text-indigo-700">
                      <FileUp size={25} />
                    </div>
                    <span className="text-sm font-semibold text-gray-800">Click to upload a PDF</span>
                    <span className="text-xs text-gray-500">PDF only · Maximum 5 MB</span>
                  </label>
                  {file && (
                    <div className="mt-4 flex items-center justify-between rounded-lg border border-indigo-200 bg-white p-3">
                      <span className="truncate text-sm text-gray-800">{file.name}</span>
                      <button type="button" onClick={resetFile} className="rounded-lg p-2 text-red-500 hover:bg-red-50" aria-label="Remove file">
                        <X size={18} />
                      </button>
                    </div>
                  )}
                  {!file && current?.attachment?.filePath && (
                    <p className="mt-4 truncate rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-700">Current: {current.attachment.fileName}</p>
                  )}
                </div>
              </div>

              {mode !== "version" && (
                <div className="md:col-span-2">
                  <label className="mb-2 block text-sm font-medium text-gray-700">Audience</label>
                  <AudiencePicker value={form.audience} onChange={(audience) => setForm((prev) => ({ ...prev, audience }))} options={audienceOptions} />
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse justify-end gap-3 border-t border-gray-200 pt-5 sm:flex-row">
              <button type="button" onClick={closeForm} disabled={saving} className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                {saving ? <RefreshCw size={16} className="animate-spin" /> : <CheckCircle2 size={17} />}
                {mode === "create" ? "Save Policy" : mode === "edit" ? "Update Policy" : "Publish New Version"}
              </button>
            </div>
          </form>
        </div>
      )}

      {detailId && <PolicyDetailPanel key={detailId} policyId={detailId} onClose={() => setDetailId(null)} />}

      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="relative">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search policies..." className="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-indigo-500" />
          </div>
          <div className="relative">
            <Filter size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-10 pr-3 text-sm outline-none focus:border-indigo-500">
              <option value="All">All Categories</option>
              {[...CATEGORIES, ...LEGACY_CATEGORIES].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500">
            <option value="All">All Statuses</option>
            <option value="Published">Published</option>
            <option value="Draft">Draft</option>
            <option value="Archived">Archived</option>
          </select>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-200 px-5 py-4">
          <h2 className="font-semibold text-gray-900">All Company Policies</h2>
          <p className="mt-1 text-xs text-gray-500">{filtered.length} policies found</p>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
            <RefreshCw size={19} className="animate-spin" /> Loading policies...
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-16 text-center text-sm text-gray-500">No policies found. Create one or change the filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-5 py-3">Policy</th>
                  <th className="px-5 py-3">Category</th>
                  <th className="px-5 py-3">Version</th>
                  <th className="px-5 py-3">Effective</th>
                  <th className="px-5 py-3">Audience</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((p) => (
                  <tr key={p._id} className="hover:bg-gray-50/70">
                    <td className="max-w-[280px] px-5 py-4">
                      <p className="font-semibold text-gray-900">{p.title}</p>
                      <p className="mt-1 truncate text-xs text-gray-500">{p.description || (p.attachment?.filePath ? "PDF attached" : "Text only")}</p>
                    </td>
                    <td className="px-5 py-4 text-gray-600">{p.category}</td>
                    <td className="px-5 py-4 text-gray-600">{p.version ? `v${p.version}` : "-"}</td>
                    <td className="px-5 py-4 text-gray-600">{formatDate(p.effectiveDate)}</td>
                    <td className="max-w-[220px] px-5 py-4 text-xs text-gray-600">{audienceSummary(p.audience, audienceOptions, POLICY_AUDIENCE_KEYS)}</td>
                    <td className="px-5 py-4">
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_STYLE[p.status] || STATUS_STYLE.Draft}`}>{p.status}</span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-1">
                        {p.attachment?.filePath && (
                          <>
                            <IconButton title="View PDF" onClick={() => openDocument(p, false)} icon={Eye} />
                            <IconButton title="Download PDF" onClick={() => openDocument(p, true)} icon={Download} />
                          </>
                        )}
                        {p.status !== "Archived" && <IconButton title="Edit" onClick={() => openForm("edit", p)} icon={Pencil} />}
                        {p.status === "Draft" && <IconButton title="Publish" onClick={() => publish(p)} icon={Send} disabled={busy === p._id} tone="green" />}
                        {p.status === "Published" && <IconButton title="Publish a new version" onClick={() => openForm("version", p)} icon={Layers} />}
                        <IconButton title={p.version ? "Acknowledgements, versions and history" : "History"} onClick={() => setDetailId(p._id)} icon={History} />
                        {p.status !== "Archived" && <IconButton title="Archive" onClick={() => archive(p)} icon={Archive} disabled={busy === p._id} tone="red" />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-sm text-indigo-800">
        <FileText size={19} className="mt-0.5 shrink-0" />
        <p>
          Employees see a published policy from its effective date if they are in its audience, and acknowledge each version. Drafts and archived
          policies are visible only to HR.
        </p>
      </div>
    </div>
  );
}

const TONES = {
  indigo: "hover:bg-indigo-50 hover:text-indigo-700",
  green: "hover:bg-green-50 hover:text-green-700",
  red: "hover:bg-red-50 hover:text-red-600",
};

function IconButton({ title, onClick, icon: Icon, disabled = false, tone = "indigo" }) {
  return (
    <button onClick={onClick} disabled={disabled} title={title} aria-label={title} className={`rounded-lg p-2 text-gray-500 disabled:opacity-50 ${TONES[tone]}`}>
      <Icon size={17} />
    </button>
  );
}
