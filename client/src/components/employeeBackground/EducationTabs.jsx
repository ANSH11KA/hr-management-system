import { useEffect, useRef, useState } from "react";
import { Check, FileCheck2, FileText, Plus } from "lucide-react";

import FileDrop from "../form/FileDrop";
import FormField, { FieldGrid } from "../form/FormField";
import { EDUCATION_TABS, LIMITS, MARKS_TYPES, STREAMS, educationByLevel, emptyCertification, emptyQualification, fieldsForLevel } from "../../shared/employeeBackground.js";
import { BgField, EntryHeader, ListError } from "./BackgroundEditors";
import { TABS, filledCertification, filledQualification, newUid, tabOfPath } from "./educationTabsModel";
import CertificateReader from "./CertificateReader";
import { REVEAL_EVENT } from "./revealField";

// Education as tabs, in this order: the seven levels (High School,
// Intermediate, ... Post Doctorate), Certifications, Resume. Shared by
// Create employee and HR's edit (EmployeeBackgroundPanel).
//
// Each level tab lists that level's entries (background.education, kept
// as one list; the tab is the entry's level) with "Add another"; a tab
// with entries shows a tick and their count. No tab is required.
// "Education not applicable" leaves the level tabs empty (nothing of them
// is saved); certifications and the resume stay.
//
// bind / set / files / setFile / stored: as in BackgroundEditors.jsx.
// resume: what the Resume tab shows and does (ResumeTab below).

const has = (value) => value !== null && value !== undefined && String(value).trim() !== "";

const COURSE_PLACEHOLDER = { "Vocational Education": "e.g. Electrician (ITI)", Graduate: "e.g. B.Tech", "Post Graduate": "e.g. MBA", Doctorate: "e.g. Ph.D in Physics", "Post Doctorate": "e.g. Materials science" };

function QualificationFields({ bind, p, item }) {
  const fields = fieldsForLevel(item.level);
  const marksLabel = item.marksType === "cgpa" ? "CGPA (0 to 10)" : "Percentage (0 to 100)";
  const one = ([key, label, required]) => {
    const common = { bind, path: `${p}.${key}`, label, required };
    switch (key) {
      case "course":
        return <BgField key={key} {...common} cleanAs="org" placeholder={COURSE_PLACEHOLDER[item.level] || ""} maxLength={LIMITS.course} size="l" />;
      case "specialization":
        return <BgField key={key} {...common} cleanAs="org" maxLength={LIMITS.specialization} hint="Optional" />;
      case "institution":
      case "boardOrUniversity":
        return <BgField key={key} {...common} cleanAs="org" size="l" hint={required ? undefined : "Optional"} />;
      case "passingYear":
      case "fromYear":
        return <BgField key={key} {...common} cleanAs="year" size="xs" inputMode="numeric" maxLength={4} hint={required ? undefined : "Optional"} />;
      case "marksType":
        return <BgField key={key} {...common} kind="select" options={MARKS_TYPES} size="s" />;
      case "marks":
        return <BgField key={key} {...common} label={marksLabel} cleanAs="marks" size="s" inputMode="decimal" maxLength={6} hint="Optional" />;
      case "rollNumber":
        return <BgField key={key} {...common} cleanAs="roll" maxLength={LIMITS.rollNumber} hint="Optional" />;
      case "stream":
        return <BgField key={key} {...common} kind="select" options={STREAMS} size="s" hint="Optional" />;
      default:
        return null;
    }
  };
  return <FieldGrid>{fields.map(one)}</FieldGrid>;
}

function LevelTab({ tab, entries, background, bind, set, files, setFile, stored, employeeName, notApplicable }) {
  const items = background.education;
  const add = () => set("education", [...items, { ...emptyQualification(), level: tab.level, uid: newUid() }]);
  const remove = (index) => {
    const uid = items[index]?.uid;
    if (uid && files[uid]) setFile(uid, null);
    set("education", items.filter((_, i) => i !== index));
  };
  const fill = (index, values) => {
    const { level: _level, ...rest } = values; // eslint-disable-line no-unused-vars
    set("education", items.map((item, i) => (i === index ? { ...item, ...rest } : item)));
  };
  const fields = fieldsForLevel(tab.level).map(([key, label]) => [key, label]);

  if (notApplicable) return <p className="text-sm text-slate-500">Not applicable: education is marked as not applicable for this employee.</p>;

  return (
    <div className="space-y-3">
      {entries.length === 0 && <p className="text-sm text-slate-500">No {tab.label} entry. Add one if it applies; this tab isn't required.</p>}
      {entries.map(({ entry: item, index }, k) => {
        const p = `education.${index}`;
        return (
          <div key={item.uid || item._id || index} className="min-w-0 rounded-lg border border-slate-200 p-4" data-testid="education-entry">
            <EntryHeader title={`${tab.label} ${k + 1}`} onRemove={() => remove(index)} removeLabel={`Remove ${tab.label} ${k + 1}`} />
            <div className="space-y-4">
              <CertificateReader
                id={`f-background-${p.replace(/\./g, "-")}-certificate`}
                file={files[item.uid] || null}
                storedName={item.certificate ? stored[item.certificate] || "Certificate on file" : ""}
                onFile={(file) => setFile(item.uid, file)}
                entry={item}
                employeeName={employeeName}
                onFill={(values) => fill(index, values)}
                fields={fields}
              />
              <QualificationFields bind={bind} p={p} item={item} />
            </div>
          </div>
        );
      })}
      {items.length < LIMITS.qualifications ? (
        <button type="button" className="btn-secondary" onClick={add}>
          <Plus size={16} aria-hidden="true" /> {entries.length ? "Add another" : `Add ${tab.label}`}
        </button>
      ) : (
        <p className="text-xs text-slate-500">At most {LIMITS.qualifications} qualifications in all.</p>
      )}
    </div>
  );
}

function CertificationsTab({ background, bind, set, files, setFile, stored }) {
  const items = background.certifications || [];
  const add = () => set("certifications", [...items, { ...emptyCertification(), uid: newUid() }]);
  const remove = (index) => {
    const uid = items[index]?.uid;
    if (uid && files[uid]) setFile(uid, null);
    set("certifications", items.filter((_, i) => i !== index));
  };
  return (
    <div className="space-y-3">
      {items.length === 0 && <p className="text-sm text-slate-500">No certification. Add courses, licences or professional certificates if there are any.</p>}
      {items.map((item, index) => {
        const p = `certifications.${index}`;
        return (
          <div key={item.uid || index} className="min-w-0 rounded-lg border border-slate-200 p-4" data-testid="certification-entry">
            <EntryHeader title={`Certification ${index + 1}`} onRemove={() => remove(index)} removeLabel={`Remove certification ${index + 1}`} />
            <FieldGrid>
              <BgField bind={bind} path={`${p}.name`} label="Certificate name" cleanAs="org" required size="l" maxLength={LIMITS.certificateName} />
              <BgField bind={bind} path={`${p}.issuedBy`} label="Issued by" cleanAs="org" required size="l" maxLength={LIMITS.certificateName} />
              <BgField bind={bind} path={`${p}.issueDate`} label="Issue date" kind="date" required size="s" />
              <BgField bind={bind} path={`${p}.validUntil`} label="Valid until" kind="date" size="s" hint="Optional" />
              <BgField bind={bind} path={`${p}.number`} label="Certificate or licence number" cleanAs="roll" maxLength={LIMITS.certificateNumber} hint="Optional" />
            </FieldGrid>
            <div className="mt-3 max-w-xl">
              <p className="mb-1 text-sm text-slate-700">
                Certificate file <span className="text-xs text-slate-500">(optional)</span>
              </p>
              {item.file && !files[item.uid] && <p className="mb-1 text-xs text-slate-600">On file: {stored[item.file] || "Certificate"}</p>}
              <FileDrop
                id={`f-background-${p.replace(/\./g, "-")}-file`}
                value={files[item.uid] || null}
                onChange={(picked) => setFile(item.uid, (Array.isArray(picked) ? picked[0] : picked) || null)}
                prompt={item.file ? "Drop a new file to replace it" : "Drop the certificate or licence"}
                compact
              />
            </div>
          </div>
        );
      })}
      <ListError bind={bind} path="certifications" />
      {items.length < LIMITS.certifications && (
        <button type="button" className="btn-secondary" onClick={add}>
          <Plus size={16} aria-hidden="true" /> {items.length ? "Add another" : "Add certification"}
        </button>
      )}
    </div>
  );
}

// The Resume tab: one current file.
//   current   { originalName, uploadedAt } on record, or null
//   pending   a File chosen but not uploaded yet (Create employee), or null
//   live      true: choosing or removing saves straight away (HR's edit)
//   onChoose(file), onRemove(), onOpen() (optional), busy, message { tone, text }
export function ResumeTab({ current = null, pending = null, live = false, onChoose, onRemove, onOpen, busy = false, message = null, idPrefix = "f-background-resume" }) {
  const [confirming, setConfirming] = useState(false);
  const shown = pending ? { originalName: pending.name } : current;
  return (
    <div className="max-w-xl space-y-3" data-testid="resume-tab">
      <p className="text-sm text-slate-600">
        One current resume (PDF or image, up to 5 MB). A new one replaces it: earlier ones are not kept.
        {live ? " Changes here are saved straight away." : " It is uploaded when the employee is created."}
      </p>
      {shown ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
          <FileCheck2 size={16} aria-hidden="true" className="shrink-0 text-emerald-700" />
          <span className="min-w-0 flex-1 break-words text-sm text-slate-900">{shown.originalName || "Resume"}</span>
          {onOpen && !pending && (
            <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={onOpen} disabled={busy}>
              <FileText size={15} aria-hidden="true" /> Open
            </button>
          )}
          {onRemove && !confirming && (
            <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => (live ? setConfirming(true) : onRemove())} disabled={busy}>
              Remove
            </button>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-500">No resume on file.</p>
      )}
      {confirming && (
        <div role="alertdialog" aria-labelledby={`${idPrefix}-confirm`} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p id={`${idPrefix}-confirm`} className="text-sm text-amber-900">
            Remove the resume? The file is deleted and can't be brought back.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary px-3 py-1.5 text-sm"
              disabled={busy}
              onClick={async () => {
                await onRemove();
                setConfirming(false);
              }}
            >
              Remove resume
            </button>
            <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={busy} onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
      {onChoose && (
        <FileDrop
          id={`${idPrefix}-file`}
          value={null}
          onChange={(picked) => {
            const file = (Array.isArray(picked) ? picked[0] : picked) || null;
            if (file) onChoose(file);
          }}
          prompt={shown ? "Drop a new resume to replace it" : "Drop the resume (PDF or image)"}
          compact
        />
      )}
      {busy && <p role="status" className="text-sm text-slate-600">Saving…</p>}
      {message?.text && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-md px-3 py-2 text-sm ${message.tone === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

// Entries saved before without a level (or with one no longer in the
// list): chosen here, they move to their tab.
function NeedsLevel({ entries, bind }) {
  if (!entries.length) return null;
  const options = EDUCATION_TABS.map((t) => ({ value: t.level, label: t.label }));
  return (
    <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3" data-testid="needs-level">
      <p className="text-sm text-amber-900">
        {entries.length === 1 ? "One qualification was" : `${entries.length} qualifications were`} saved without a level. Choose the level to put it on its tab.
      </p>
      {entries.map(({ entry, index }) => (
        <div key={entry.uid || index} className="flex min-w-0 flex-wrap items-end gap-3">
          <p className="min-w-0 flex-1 break-words text-sm text-slate-800">{[entry.course, entry.institution, entry.passingYear].filter(has).join(" · ") || `Qualification ${index + 1}`}</p>
          <BgField bind={bind} path={`education.${index}.level`} label="Level" kind="select" options={options} required size="m" />
        </div>
      ))}
    </div>
  );
}

export default function EducationTabs({ background, bind, set, files = {}, setFile, stored = {}, employeeName = "", resume }) {
  const [active, setActive] = useState(TABS[0].key);
  const tabRefs = useRef({});
  const backgroundRef = useRef(background);
  useEffect(() => {
    backgroundRef.current = background;
  });

  // A field in another tab is about to be focused (errors, "Still to do").
  useEffect(() => {
    const onReveal = (event) => {
      const key = tabOfPath(backgroundRef.current, event.detail);
      if (key) setActive(key);
    };
    window.addEventListener(REVEAL_EVENT, onReveal);
    return () => window.removeEventListener(REVEAL_EVENT, onReveal);
  }, []);

  const notApplicable = background.educationNotApplicable === true;
  const groups = educationByLevel(background.education);
  const certifications = background.certifications || [];
  const errorIn = (paths) => paths.some((path) => bind(path).error);

  const stateOf = (tab) => {
    if (tab.level) {
      const entries = groups[tab.level];
      const count = notApplicable ? 0 : entries.filter(({ entry }) => filledQualification(entry)).length;
      const error = !notApplicable && errorIn(entries.flatMap(({ index, entry }) => ["level", ...fieldsForLevel(entry.level).map(([k]) => k)].map((k) => `education.${index}.${k}`)));
      return { count, error };
    }
    if (tab.key === "certifications") {
      const count = certifications.filter(filledCertification).length;
      const error = errorIn(["certifications", ...certifications.flatMap((_, i) => ["name", "issuedBy", "issueDate", "validUntil", "number", "file"].map((k) => `certifications.${i}.${k}`))]);
      return { count, error };
    }
    return { count: resume?.pending || resume?.current ? 1 : 0, error: resume?.message?.tone === "error" };
  };

  const move = (event, index) => {
    const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const key = TABS[(next + TABS.length) % TABS.length].key;
    setActive(key);
    tabRefs.current[key]?.focus();
  };

  const tab = TABS.find((t) => t.key === active) || TABS[0];
  const props = { background, bind, set, files, setFile, stored, employeeName };

  return (
    <div className="min-w-0 space-y-4" data-testid="education-tabs">
      <FormField
        id="f-background-educationNotApplicable"
        field={{ name: "educationNotApplicable", label: "Education not applicable", kind: "checkbox", hint: "No formal education to record. Certifications and the resume can still be added." }}
        value={notApplicable}
        onChange={(_, value) => set("educationNotApplicable", Boolean(value))}
      />
      {notApplicable && groups && Object.values(groups).some((list) => list.some(({ entry }) => filledQualification(entry))) && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">The qualifications entered are not saved while education is marked not applicable.</p>
      )}

      {!notApplicable && <NeedsLevel entries={groups[""]} bind={bind} />}

      <div className="min-w-0 max-w-full">
        <div role="tablist" aria-label="Education" className="flex max-w-full gap-1 overflow-x-auto border-b border-slate-200 pb-px [scrollbar-width:thin]" data-testid="education-tablist">
          {TABS.map((t, index) => {
            const { count, error } = stateOf(t);
            const selected = t.key === tab.key;
            return (
              <button
                key={t.key}
                ref={(element) => {
                  tabRefs.current[t.key] = element;
                }}
                type="button"
                role="tab"
                id={`edu-tab-${t.key}`}
                aria-selected={selected}
                aria-controls={`edu-panel-${t.key}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(t.key)}
                onKeyDown={(event) => move(event, index)}
                className={`-mb-px flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm transition focus:outline-none focus-visible:bg-indigo-50 ${
                  selected ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
                {count > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 text-xs font-medium text-emerald-700" aria-label={`${count} ${count === 1 ? "entry" : "entries"}`}>
                    <Check size={12} aria-hidden="true" />
                    {count}
                  </span>
                )}
                {error && <span className="h-2 w-2 rounded-full bg-red-600" aria-label="needs attention" />}
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" id={`edu-panel-${tab.key}`} aria-labelledby={`edu-tab-${tab.key}`} className="min-w-0" data-testid={`edu-panel-${tab.key}`}>
        {tab.level && <LevelTab tab={tab} entries={groups[tab.level]} notApplicable={notApplicable} {...props} />}
        {tab.key === "certifications" && <CertificationsTab {...props} />}
        {tab.key === "resume" && (resume ? <ResumeTab {...resume} /> : <p className="text-sm text-slate-500">The resume can be added once the employee is saved.</p>)}
      </div>
      <ListError bind={bind} path="education" />
    </div>
  );
}
