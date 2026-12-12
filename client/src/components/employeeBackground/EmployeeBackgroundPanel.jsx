import { useEffect, useMemo, useState } from "react";
import { Pencil } from "lucide-react";

import api, { errMsg } from "../../api";
import { backgroundToForm, checkBackground } from "../../shared/employeeBackground.js";
import { EmergencyContactsEditor, ExperienceEditor } from "./BackgroundEditors";
import BackgroundView from "./BackgroundView";
import EducationTabs from "./EducationTabs";
import { errorsFromServer, getBackground, removeResume, replaceResume, saveBackground, uploadBackgroundDocument } from "./backgroundApi";
import { revealField } from "./revealField";

const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const fieldId = (path) => `f-background-${path.replace(/\./g, "-")}`;
const uid = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const getIn = (source, path) => path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), source);
const setIn = (source, path, value) => {
  const [head, ...rest] = path.split(".");
  if (Array.isArray(source)) {
    const copy = source.slice();
    copy[Number(head)] = rest.length ? setIn(source[Number(head)] ?? {}, rest.join("."), value) : value;
    return copy;
  }
  return { ...source, [head]: rest.length ? setIn(source?.[head] ?? {}, rest.join("."), value) : value };
};

// HR: an employee's education (tabs by level, certifications, resume),
// emergency contacts, previous employment and references, shown and
// edited in one place (Employees page). The resume is saved straight
// away; the rest with Save.
//   employee  { _id, phone, personal: { firstName, lastName, dateOfBirth } }
//   only      show just "education" | "emergency" | "employment" (editing
//             always shows all three: they are checked and saved together)
//   readOnly  no Edit button (the Employees preview)
export default function EmployeeBackgroundPanel({ employee, only, readOnly = false }) {
  const id = employee?._id;
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [files, setFiles] = useState({});
  const [touched, setTouched] = useState({});
  const [showAll, setShowAll] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ tone: "", text: "" });
  const [resumeBusy, setResumeBusy] = useState(false);
  const [resumeMessage, setResumeMessage] = useState({ tone: "", text: "" });

  useEffect(() => {
    if (!id) return undefined;
    let ignore = false;
    getBackground(id)
      .then((out) => !ignore && setData(out))
      .catch((error) => !ignore && setLoadError(errMsg(error)));
    return () => {
      ignore = true;
    };
  }, [id]);

  const dob = String(employee?.personal?.dateOfBirth || "").slice(0, 10);
  const employeeName = [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ");
  const stored = useMemo(() => Object.fromEntries((data?.documents || []).map((d) => [String(d._id), d.originalName])), [data]);
  const errors = useMemo(() => (draft ? { ...checkBackground(draft, { today: istToday(), dob, ownPhone: employee?.phone || "" }), ...serverErrors } : {}), [draft, dob, employee?.phone, serverErrors]);

  const startEdit = () => {
    const form = backgroundToForm(data.background);
    form.education = form.education.map((q) => ({ ...q, uid: uid() }));
    form.certifications = form.certifications.map((c) => ({ ...c, uid: uid() }));
    form.employmentHistory = form.employmentHistory.map(({ experienceYears, ...e }) => ({ ...e, uid: uid() })); // eslint-disable-line no-unused-vars
    setDraft(form);
    setFiles({});
    setTouched({});
    setShowAll(false);
    setServerErrors({});
    setMessage({ tone: "", text: "" });
    setResumeMessage({ tone: "", text: "" });
    setEditing(true);
  };

  const bind = (path) => ({
    id: fieldId(path),
    value: getIn(draft, path),
    error: showAll || touched[path] ? errors[path] : undefined,
    onBlur: () => setTouched((t) => ({ ...t, [path]: true })),
    onChange: (value) => {
      setDraft((d) => setIn(d, path, value));
      setServerErrors((e) => {
        if (!e[path]) return e;
        const next = { ...e };
        delete next[path];
        return next;
      });
    },
  });
  const set = (path, value) => setDraft((d) => ({ ...d, [path]: value }));
  const setFile = (key, file) =>
    setFiles((current) => {
      const next = { ...current };
      if (file) next[key] = file;
      else delete next[key];
      return next;
    });

  const resumeAction = async (run) => {
    setResumeBusy(true);
    setResumeMessage({ tone: "", text: "" });
    try {
      const out = await run();
      setData((d) => ({ ...d, resume: out.resume }));
      setResumeMessage({ tone: "ok", text: out.message || "Saved." });
    } catch (error) {
      setResumeMessage({ tone: "error", text: errMsg(error) });
    } finally {
      setResumeBusy(false);
    }
  };

  const openDocument = async (documentId) => {
    try {
      const response = await api.get(`/employees/${id}/documents/${documentId}`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      setMessage({ tone: "error", text: errMsg(error) });
    }
  };

  const save = async () => {
    setShowAll(true);
    const local = checkBackground(draft, { today: istToday(), dob, ownPhone: employee?.phone || "" });
    if (Object.keys(local).length) {
      setMessage({ tone: "error", text: "Some details need attention. They are marked below." });
      const first = Object.keys(local)[0];
      revealField(first);
      requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(fieldId(first))?.focus()));
      return;
    }
    setSaving(true);
    setMessage({ tone: "", text: "" });
    try {
      // New files first; each entry then points at its document.
      let next = draft;
      for (const [i, q] of draft.education.entries()) {
        if (!files[q.uid]) continue;
        const { document } = await uploadBackgroundDocument(id, files[q.uid], "certificate");
        next = setIn(next, `education.${i}.certificate`, String(document._id));
      }
      for (const [i, c] of (draft.certifications || []).entries()) {
        if (!files[c.uid]) continue;
        const { document } = await uploadBackgroundDocument(id, files[c.uid], "certification");
        next = setIn(next, `certifications.${i}.file`, String(document._id));
      }
      if (!draft.isFresher) {
        for (const [i, e] of draft.employmentHistory.entries()) {
          if (!files[e.uid]) continue;
          const { document } = await uploadBackgroundDocument(id, files[e.uid], "experienceLetter");
          next = setIn(next, `employmentHistory.${i}.experienceLetter`, String(document._id));
        }
      }
      const strip = ({ uid: _uid, _id, marksText, ...rest }) => rest; // eslint-disable-line no-unused-vars
      const body = {
        ...next,
        education: next.education.map(strip),
        certifications: (next.certifications || []).map(strip),
        employmentHistory: next.employmentHistory.map(strip),
      };
      const out = await saveBackground(id, body);
      setData(out);
      setEditing(false);
      setDraft(null);
      setFiles({});
      setMessage({ tone: "ok", text: out.message || "Saved." });
    } catch (error) {
      setServerErrors(errorsFromServer(error));
      setMessage({ tone: "error", text: errMsg(error) });
    } finally {
      setSaving(false);
    }
  };

  if (loadError) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{loadError}</p>;
  if (!data) return <p role="status" className="text-sm text-slate-500">Loading…</p>;

  const parts = only ? [only] : ["education", "emergency", "employment"];
  const note = message.text && (
    <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-md px-3 py-2 text-sm ${message.tone === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>
      {message.text}
    </p>
  );

  if (!editing) {
    return (
      <div className="space-y-4" data-testid="background-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">Seen only by HR and the employee. Managers don't see these details.</p>
          {data.canEdit && !readOnly && (
            <button type="button" className="btn-secondary" onClick={startEdit}>
              <Pencil size={15} aria-hidden="true" /> Edit
            </button>
          )}
        </div>
        {note}
        <BackgroundView background={data.background} documents={stored} onOpenDocument={openDocument} show={parts} resume={data.resume} />
      </div>
    );
  }

  const editorProps = { background: draft, bind, set, files, setFile, stored };
  return (
    <div className="space-y-5" data-testid="background-editor">
      <section className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-800">Education</h4>
        <EducationTabs
          {...editorProps}
          employeeName={employeeName}
          resume={{
            live: true,
            current: data.resume,
            busy: resumeBusy,
            message: resumeMessage,
            onChoose: (file) => resumeAction(() => replaceResume(id, file)),
            onRemove: () => resumeAction(() => removeResume(id)),
            onOpen: data.resume ? () => openDocument(data.resume._id) : undefined,
            idPrefix: "f-background-resume",
          }}
        />
      </section>
      <section className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-800">Emergency contacts</h4>
        <EmergencyContactsEditor {...editorProps} />
      </section>
      <ExperienceEditor {...editorProps} />
      {note}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary" disabled={saving} onClick={() => { setEditing(false); setDraft(null); setFiles({}); setMessage({ tone: "", text: "" }); }}>
          Cancel
        </button>
        <button type="button" className="btn-primary" disabled={saving} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
