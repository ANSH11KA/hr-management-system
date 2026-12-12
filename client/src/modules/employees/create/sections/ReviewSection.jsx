import { Pencil, TriangleAlert } from "lucide-react";

import SectionStatusIcon from "../../../organization/components/companyProfile/SectionStatusIcon";
import { ATTENDANCE_MODES, SECTIONS } from "../formModel";
import { levelLabel } from "../../../../shared/employeeBackground.js";
import { focusField } from "./focusField";
import { STATUS_ICON } from "./statusIcon";

const text = (value) => String(value ?? "").trim();
const join = (...parts) => parts.map(text).filter(Boolean).join(" ");
const address = (a) => [a.line1, a.line2, a.locality, a.city, a.district, a.state, a.pin].map(text).filter(Boolean).join(", ");
const maskTail = (value, keep = 4) => (text(value) ? `•••• ${text(value).slice(-keep)}` : "");

const summary = (key, form, { files, photo, managerName }) => {
  const { personal, identity, contact, job, bank, statutory, background, login, attendance } = form;
  const contactLine = (c) => join(c.name, (c.relation === "Other" ? c.relationOther : c.relation) && `(${c.relation === "Other" ? c.relationOther : c.relation})`, c.phone);
  switch (key) {
    case "personal":
      return [
        ["Name", join(personal.firstName, personal.middleName, personal.lastName)],
        ["Father's name", personal.fatherName],
        ["Date of birth", personal.dateOfBirth],
        ["Gender", personal.gender],
      ];
    case "identity":
      return [
        ["Aadhaar", text(identity.aadhaarLast4) ? `XXXX XXXX ${text(identity.aadhaarLast4).slice(-4)}` : ""],
        ["PAN", identity.panNumber],
        ["Passport", identity.passportNumber],
        ["Voter ID", identity.voterId],
        ["Driving licence", identity.drivingLicence],
        ["Photo", photo ? photo.name : ""],
      ];
    case "contact":
      return [
        ["Mobile", contact.phone],
        ["Personal email", contact.personalEmail],
        ["Current address", address(contact.current)],
        ["Permanent address", contact.permanentSame ? "Same as current" : address(contact.permanent)],
        ["Emergency contact 1", contactLine(background.emergencyContacts[0] || {})],
        ["Emergency contact 2", contactLine(background.emergencyContacts[1] || {})],
      ];
    case "job":
      return [
        ["Employee ID", job.employeeId],
        ["Joining", job.joiningDate],
        ["Type", job.employmentType],
        ["Department", job.department],
        ["Designation", job.designation],
        ["Manager", managerName],
        ["Probation", text(job.probationMonths) ? `${job.probationMonths} months` : ""],
        ["Notice period", text(job.noticeDays) ? `${job.noticeDays} days` : ""],
        ["Annual CTC", text(job.annualCtc) ? `₹${Number(job.annualCtc).toLocaleString("en-IN")}` : ""],
      ];
    case "bank":
      return [
        ["Account holder", bank.accountHolderName],
        ["Account", maskTail(bank.accountNumber)],
        ["IFSC", join(bank.ifscCode, bank.bankName && `· ${bank.bankName}`)],
        ["MICR", bank.micr],
        ["UAN", statutory.uan],
        ["ESIC", statutory.esicNumber],
      ];
    case "education":
      return [
        ["Qualifications", background.educationNotApplicable ? "Not applicable" : background.education.map((q) => join(q.course || levelLabel(q.level), text(q.passingYear) && `(${q.passingYear})`)).filter(Boolean).join(", ")],
        ["Certifications", (background.certifications || []).map((c) => text(c.name)).filter(Boolean).join(", ")],
      ];
    case "experience":
      return background.isFresher
        ? [["Previous employment", "Fresher: not applicable"]]
        : [
            ["Previous employers", background.employmentHistory.map((e) => text(e.company)).filter(Boolean).join(", ")],
            ["References", background.references.map((r) => text(r.name)).filter(Boolean).join(", ")],
          ];
    case "documents":
      return [
        ["Documents", files.map((entry) => entry.type || entry.file.name).join(", ")],
      ];
    case "login":
      return [
        ["Login email", login.email],
        ["Access", login.role === "manager" ? "Manager" : "Employee"],
        ["Attendance", ATTENDANCE_MODES.find((mode) => mode.value === attendance.mode)?.label],
        ["Biometric consent", attendance.mode === "web" ? "" : attendance.consentGiven ? `Given ${attendance.consentDate}` : "Not recorded"],
      ];
    default:
      return [];
  }
};

// 9 Review & create: every remaining error and check (each links to its
// field), then a card per section.
//   problems: [{ section, path, label, message, kind: missing | error | check }]
export default function ReviewSection({ form, statuses, ctx, problems, onEdit, managerName }) {
  const blocking = problems.filter((p) => p.kind !== "check");
  const checks = problems.filter((p) => p.kind === "check");
  const open = (item) => {
    onEdit(item.section);
    focusField(item.path);
  };
  const titleOf = (key) => SECTIONS.find((section) => section.key === key)?.tab;

  return (
    <div className="space-y-4">
      {blocking.length > 0 ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" role="status">
          <p className="font-medium">
            {blocking.length} {blocking.length === 1 ? "item" : "items"} to fix before you can create the employee
          </p>
          <ul className="mt-1 space-y-0.5">
            {blocking.map((item) => (
              <li key={item.path}>
                <button type="button" className="text-left underline decoration-red-300 underline-offset-2 hover:text-red-950" onClick={() => open(item)}>
                  <span className="font-medium">{titleOf(item.section)}</span> · {item.kind === "missing" ? item.message : `${item.label}: ${item.message}`}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          Everything required is filled in and valid. Check the details, then create the employee.
        </p>
      )}

      {checks.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          <p className="flex items-center gap-1.5 font-medium">
            <TriangleAlert size={15} aria-hidden="true" /> {checks.length} {checks.length === 1 ? "detail needs" : "details need"} your check
          </p>
          <ul className="mt-1 space-y-0.5">
            {checks.map((item) => (
              <li key={item.path}>
                <button type="button" className="text-left underline decoration-amber-400 underline-offset-2 hover:text-amber-950" onClick={() => open(item)}>
                  <span className="font-medium">{item.label}</span>: {item.message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {SECTIONS.filter((section) => section.key !== "review").map((section) => {
          const rows = summary(section.key, form, { ...ctx, managerName }).filter(([, value]) => text(value));
          const missing = problems.some((p) => p.section === section.key);
          return (
            <section key={section.key} className="card space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <SectionStatusIcon status={STATUS_ICON[statuses[section.key]]} size={16} />
                  {section.title}
                  {!section.required && <span className="text-xs font-normal text-slate-500">optional</span>}
                </h3>
                <button type="button" className="inline-flex items-center gap-1 text-sm text-indigo-700 hover:underline" onClick={() => onEdit(section.key)}>
                  <Pencil size={14} aria-hidden="true" /> Edit
                </button>
              </div>
              {rows.length ? (
                <dl className="grid grid-cols-[minmax(110px,auto)_1fr] gap-x-3 gap-y-1 text-sm">
                  {rows.map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt className="text-slate-500">{label}</dt>
                      <dd className="break-words text-slate-900">{value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-slate-500">{missing ? "Not filled in yet." : "Nothing added."}</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
