import { Plus, Trash2 } from "lucide-react";

import FileDrop from "../form/FileDrop";
import FormField, { FieldGrid } from "../form/FormField";
import { RULES } from "../../shared/fieldRules.js";
import { LIMITS, MARKS_TYPES, QUALIFICATION_LEVELS, RELATIONS, emptyQualification } from "../../shared/employeeBackground.js";
import CertificateReader from "./CertificateReader";

// Education, emergency contacts and previous employment / references
// editors, shared by Create employee, HR's edit and the employee's
// Profile (contacts only).
//
// bind(path) -> { id, value, error, onBlur, onChange(value) } for a path
//   inside the background ("education.0.course"); the page decides when
//   errors show.
// set(path, value) replaces a list or a flag ("education", "isFresher").
// files: { [entry uid]: File } chosen on this page; setFile(uid, file).
// stored: { [document id]: original name } of files already on record.

const clean = (rule) => (value) => (typeof value === "string" ? RULES[rule].clean(value) : value);
const CLEAN = {
  name: clean("fullName"),
  org: clean("orgName"),
  designation: clean("designation"),
  address: clean("longAddress"),
  roll: clean("docNumber"),
  phone: (value) => String(value || "").replace(/[^\d+\s-]/g, "").slice(0, 16),
  year: (value) => String(value || "").replace(/\D/g, "").slice(0, 4),
  marks: (value) => String(value || "").replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 6),
  plain: (value) => value,
};

function BgField({ bind, path, label, cleanAs = "plain", required = false, ...extra }) {
  const b = bind(path);
  return (
    <FormField
      id={b.id}
      field={{ name: path, label, required, autoComplete: "off", ...extra }}
      value={b.value ?? ""}
      error={b.error}
      onBlur={b.onBlur}
      onChange={(_, value) => b.onChange(CLEAN[cleanAs](value))}
    />
  );
}

function ListError({ bind, path }) {
  const { error, id } = bind(path);
  return error ? (
    <p id={id} role="alert" className="text-sm text-red-700">
      {error}
    </p>
  ) : null;
}

function EntryHeader({ title, onRemove, removeLabel }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <p className="text-sm font-medium text-slate-700">{title}</p>
      {onRemove && (
        <button type="button" className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-700" aria-label={removeLabel} onClick={onRemove}>
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );
}

const newUid = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// --------------------------------------------------
// Education
// --------------------------------------------------

export function EducationEditor({ background, bind, set, files = {}, setFile, stored = {}, employeeName = "" }) {
  const items = background.education;
  const add = () => set("education", [...items, { ...emptyQualification(), uid: newUid() }]);
  const remove = (index) => {
    const uid = items[index]?.uid;
    if (uid && files[uid]) setFile(uid, null);
    set("education", items.filter((_, i) => i !== index));
  };
  const fill = (index, values) => set("education", items.map((item, i) => (i === index ? { ...item, ...values } : item)));

  return (
    <div className="space-y-3">
      {items.length === 0 && <p className="text-sm text-slate-500">No qualifications added.</p>}
      {items.map((item, index) => {
        const p = `education.${index}`;
        const marksLabel = item.marksType === "cgpa" ? "CGPA (0 to 10)" : "Percentage (0 to 100)";
        return (
          <div key={item.uid || item._id || index} className="rounded-lg border border-slate-200 p-4" data-testid="education-entry">
            <EntryHeader title={`Qualification ${index + 1}`} onRemove={() => remove(index)} removeLabel={`Remove qualification ${index + 1}`} />
            <div className="space-y-4">
              <CertificateReader
                id={`f-background-${p.replace(/\./g, "-")}-certificate`}
                file={files[item.uid] || null}
                storedName={item.certificate ? stored[item.certificate] || "Certificate on file" : ""}
                onFile={(file) => setFile(item.uid, file)}
                entry={item}
                employeeName={employeeName}
                onFill={(values) => fill(index, values)}
              />
              <FieldGrid>
                <BgField bind={bind} path={`${p}.level`} label="Level" kind="select" options={QUALIFICATION_LEVELS} required size="m" />
                <BgField bind={bind} path={`${p}.course`} label="Course or degree" cleanAs="org" required placeholder="e.g. B.Tech" maxLength={LIMITS.course} />
                <BgField bind={bind} path={`${p}.specialization`} label="Specialisation" cleanAs="org" maxLength={LIMITS.specialization} />
                <BgField bind={bind} path={`${p}.institution`} label="Institution" cleanAs="org" required size="l" />
                <BgField bind={bind} path={`${p}.boardOrUniversity`} label="Board or university" cleanAs="org" size="l" />
                <BgField bind={bind} path={`${p}.passingYear`} label="Year of passing" cleanAs="year" required size="xs" inputMode="numeric" maxLength={4} />
                <BgField bind={bind} path={`${p}.marksType`} label="Marks as" kind="select" options={MARKS_TYPES} size="s" />
                <BgField bind={bind} path={`${p}.marks`} label={marksLabel} cleanAs="marks" size="s" inputMode="decimal" maxLength={6} />
                <BgField bind={bind} path={`${p}.rollNumber`} label="Roll or registration number" cleanAs="roll" maxLength={LIMITS.rollNumber} hint="Optional" />
              </FieldGrid>
            </div>
          </div>
        );
      })}
      <ListError bind={bind} path="education" />
      {items.length < LIMITS.qualifications && (
        <button type="button" className="btn-secondary" onClick={add}>
          <Plus size={16} aria-hidden="true" /> Add qualification
        </button>
      )}
    </div>
  );
}

// --------------------------------------------------
// Emergency contacts
// --------------------------------------------------

export function EmergencyContactsEditor({ background, bind }) {
  return (
    <div className="space-y-3">
      {background.emergencyContacts.slice(0, 2).map((contact, index) => {
        const p = `emergencyContacts.${index}`;
        return (
          <div key={index} className="rounded-lg border border-slate-200 p-4" data-testid="emergency-contact">
            <EntryHeader title={index === 0 ? "Emergency contact 1" : "Emergency contact 2 (optional)"} />
            <FieldGrid>
              <BgField bind={bind} path={`${p}.name`} label="Name" cleanAs="name" required={index === 0} autoComplete="off" />
              <BgField bind={bind} path={`${p}.relation`} label="Relation to the employee" kind="select" options={RELATIONS} required={index === 0} size="s" />
              {contact.relation === "Other" && <BgField bind={bind} path={`${p}.relationOther`} label="Relation" cleanAs="name" required maxLength={LIMITS.relationOther} size="s" />}
              <BgField bind={bind} path={`${p}.phone`} label="Mobile number" cleanAs="phone" kind="tel" required={index === 0} inputMode="tel" placeholder="10 digits" size="s" />
              <BgField bind={bind} path={`${p}.email`} label="Email" kind="email" hint="Optional" />
              <BgField bind={bind} path={`${p}.address`} label="Address" cleanAs="address" required={index === 0} size="full" maxLength={300} />
            </FieldGrid>
          </div>
        );
      })}
    </div>
  );
}

// --------------------------------------------------
// Fresher, previous employment and references
// --------------------------------------------------

export function ExperienceEditor({ background, bind, set, files = {}, setFile, stored = {} }) {
  const jobs = background.employmentHistory;
  const fresher = background.isFresher === true;
  const add = () => set("employmentHistory", [...jobs, { company: "", designation: "", fromDate: "", toDate: "", reasonForLeaving: "", experienceLetter: null, uid: newUid() }]);
  const remove = (index) => {
    const uid = jobs[index]?.uid;
    if (uid && files[uid]) setFile(uid, null);
    set("employmentHistory", jobs.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-4">
      <FormField
        id="f-background-isFresher"
        field={{ name: "isFresher", label: "Fresher: no previous employment", kind: "checkbox", hint: "Previous employment and references are then not needed." }}
        value={fresher}
        onChange={(_, value) => set("isFresher", Boolean(value))}
      />

      <section className="space-y-3" aria-labelledby="bg-employment-title">
        <h4 id="bg-employment-title" className="text-sm font-semibold text-slate-800">
          Previous employment {fresher && <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">Not applicable</span>}
        </h4>
        {fresher ? (
          <p className="text-sm text-slate-500">Not applicable: the employee is a fresher.</p>
        ) : (
          <>
            {jobs.length === 0 && <p className="text-sm text-slate-500">No previous employer added yet.</p>}
            {jobs.map((job, index) => {
              const p = `employmentHistory.${index}`;
              return (
                <div key={job.uid || index} className="rounded-lg border border-slate-200 p-4" data-testid="employer-entry">
                  <EntryHeader title={`Employer ${index + 1}`} onRemove={() => remove(index)} removeLabel={`Remove employer ${index + 1}`} />
                  <FieldGrid>
                    <BgField bind={bind} path={`${p}.company`} label="Company" cleanAs="org" required size="l" />
                    <BgField bind={bind} path={`${p}.designation`} label="Designation" cleanAs="designation" required />
                    <BgField bind={bind} path={`${p}.fromDate`} label="From" kind="date" required size="s" />
                    <BgField bind={bind} path={`${p}.toDate`} label="To" kind="date" required size="s" />
                    <BgField bind={bind} path={`${p}.reasonForLeaving`} label="Reason for leaving" kind="textarea" rows={2} maxLength={LIMITS.reason} hint="Optional" size="full" />
                  </FieldGrid>
                  <div className="mt-3 max-w-xl">
                    <p className="mb-1 text-sm text-slate-700">
                      Experience letter <span className="text-xs text-slate-500">(optional)</span>
                    </p>
                    {job.experienceLetter && !files[job.uid] && <p className="mb-1 text-xs text-slate-600">On file: {stored[job.experienceLetter] || "Experience letter"}</p>}
                    <FileDrop
                      id={`f-background-${p.replace(/\./g, "-")}-experienceLetter`}
                      value={files[job.uid] || null}
                      onChange={(picked) => setFile(job.uid, (Array.isArray(picked) ? picked[0] : picked) || null)}
                      prompt="Drop the experience or relieving letter"
                      compact
                    />
                  </div>
                </div>
              );
            })}
            <ListError bind={bind} path="employmentHistory" />
            {jobs.length < LIMITS.employers && (
              <button type="button" className="btn-secondary" onClick={add}>
                <Plus size={16} aria-hidden="true" /> Add employer
              </button>
            )}
          </>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="bg-references-title">
        <h4 id="bg-references-title" className="text-sm font-semibold text-slate-800">
          Official references {fresher && <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">Not applicable</span>}
        </h4>
        {fresher ? (
          <p className="text-sm text-slate-500">Not applicable: the employee is a fresher.</p>
        ) : (
          <>
            <p className="text-sm text-slate-500">Two people from previous employers. The first is required.</p>
            {background.references.slice(0, 2).map((_, index) => {
              const p = `references.${index}`;
              return (
                <div key={index} className="rounded-lg border border-slate-200 p-4" data-testid="reference-entry">
                  <EntryHeader title={index === 0 ? "Reference 1" : "Reference 2 (optional)"} />
                  <FieldGrid>
                    <BgField bind={bind} path={`${p}.name`} label="Name" cleanAs="name" required={index === 0} />
                    <BgField bind={bind} path={`${p}.company`} label="Company" cleanAs="org" required={index === 0} size="l" />
                    <BgField bind={bind} path={`${p}.designation`} label="Designation" cleanAs="designation" required={index === 0} />
                    <BgField bind={bind} path={`${p}.phone`} label="Mobile number" cleanAs="phone" kind="tel" required={index === 0} inputMode="tel" placeholder="10 digits" size="s" />
                    <BgField bind={bind} path={`${p}.email`} label="Email" kind="email" required={index === 0} />
                  </FieldGrid>
                </div>
              );
            })}
          </>
        )}
      </section>
    </div>
  );
}
