import { GraduationCap, Phone, Briefcase, UserCheck } from "lucide-react";

import { MARKS_TYPES } from "../../shared/employeeBackground.js";

const text = (value) => (value === null || value === undefined ? "" : String(value).trim());
const relationOf = (c) => (c.relation === "Other" ? text(c.relationOther) || "Other" : text(c.relation));
const marksOf = (q) => (text(q.marks) ? `${q.marks}${q.marksType === "cgpa" ? " CGPA" : q.marksType === "percentage" ? "%" : ""}` : text(q.marksText));
const dateText = (value) => {
  const v = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const [y, m, d] = v.split("-");
  return `${d}/${m}/${y}`;
};

function Block({ icon: Icon, title, children }) {
  return (
    <section className="space-y-2">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <Icon size={16} aria-hidden="true" className="text-slate-500" /> {title}
      </h4>
      {children}
    </section>
  );
}

function Row({ label, value }) {
  if (!text(value)) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-x-2 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-900">{value}</dd>
    </div>
  );
}

const Empty = ({ children }) => <p className="text-sm text-slate-500">{children}</p>;

// Read-only: education, emergency contacts, previous employment and
// references. documents: { [id]: original name }; onOpenDocument(id)
// opens a file (HR), or leave it out.
export default function BackgroundView({ background, documents = {}, onOpenDocument, show = ["education", "emergency", "employment"] }) {
  if (!background) return null;
  const fileButton = (id, label) =>
    id ? (
      onOpenDocument ? (
        <button type="button" className="text-sm text-indigo-700 hover:underline" onClick={() => onOpenDocument(id)}>
          {label}: {documents[id] || "open"}
        </button>
      ) : (
        <p className="text-sm text-slate-600">{label} on file</p>
      )
    ) : null;

  return (
    <div className="space-y-5">
      {background.legacy && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">Recorded before the new form: only one contact and the last company were kept. Edit to complete them.</p>
      )}
      {show.includes("education") && (
        <Block icon={GraduationCap} title="Education">
          {background.education.length ? (
            <ul className="space-y-3">
              {background.education.map((q, i) => (
                <li key={q._id || i} className="rounded-lg border border-slate-200 p-3">
                  <p className="font-medium text-slate-900">
                    {text(q.course) || "Qualification"}
                    {text(q.specialization) && <span className="font-normal text-slate-600"> · {q.specialization}</span>}
                  </p>
                  <dl className="mt-1 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
                    <Row label="Level" value={q.level} />
                    <Row label="Institution" value={q.institution} />
                    <Row label="Board or university" value={q.boardOrUniversity} />
                    <Row label="Year of passing" value={q.passingYear} />
                    <Row label={MARKS_TYPES.find((t) => t.value === q.marksType)?.label || "Marks"} value={marksOf(q)} />
                    <Row label="Roll number" value={q.rollNumber} />
                  </dl>
                  <div className="mt-1">{fileButton(q.certificate, "Certificate")}</div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No qualifications recorded.</Empty>
          )}
        </Block>
      )}

      {show.includes("emergency") && (
        <Block icon={Phone} title="Emergency contacts">
          {background.emergencyContacts.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {background.emergencyContacts.map((c, i) => (
                <li key={i} className="rounded-lg border border-slate-200 p-3" data-testid="emergency-contact-view">
                  <p className="font-medium text-slate-900">
                    {c.name} {relationOf(c) && <span className="font-normal text-slate-600">({relationOf(c)})</span>}
                  </p>
                  <dl className="mt-1 space-y-0.5">
                    <Row label="Mobile" value={c.phone} />
                    <Row label="Email" value={c.email} />
                    <Row label="Address" value={c.address} />
                  </dl>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No emergency contact recorded.</Empty>
          )}
        </Block>
      )}

      {show.includes("employment") && (
        <>
          <Block icon={Briefcase} title="Previous employment">
            {background.isFresher ? (
              <Empty>Fresher: not applicable.</Empty>
            ) : background.employmentHistory.length ? (
              <ul className="space-y-3">
                {background.employmentHistory.map((e, i) => (
                  <li key={i} className="rounded-lg border border-slate-200 p-3">
                    <p className="font-medium text-slate-900">
                      {e.company} {text(e.designation) && <span className="font-normal text-slate-600">· {e.designation}</span>}
                    </p>
                    <dl className="mt-1 space-y-0.5">
                      <Row label="From" value={[dateText(e.fromDate), dateText(e.toDate)].filter(Boolean).join(" to ")} />
                      <Row label="Experience" value={e.experienceYears ? `${e.experienceYears} years` : ""} />
                      <Row label="Reason for leaving" value={e.reasonForLeaving} />
                    </dl>
                    <div className="mt-1">{fileButton(e.experienceLetter, "Experience letter")}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No previous employment recorded.</Empty>
            )}
          </Block>
          <Block icon={UserCheck} title="Official references">
            {background.isFresher ? (
              <Empty>Fresher: not applicable.</Empty>
            ) : background.references.length ? (
              <ul className="grid gap-3 sm:grid-cols-2">
                {background.references.map((r, i) => (
                  <li key={i} className="rounded-lg border border-slate-200 p-3">
                    <p className="font-medium text-slate-900">{r.name}</p>
                    <dl className="mt-1 space-y-0.5">
                      <Row label="Company" value={[r.designation, r.company].filter(Boolean).join(", ")} />
                      <Row label="Mobile" value={r.phone} />
                      <Row label="Email" value={r.email} />
                    </dl>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No references recorded.</Empty>
            )}
          </Block>
        </>
      )}
    </div>
  );
}
