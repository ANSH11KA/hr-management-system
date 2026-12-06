import { Pencil } from "lucide-react";

import SectionStatusIcon from "../../../organization/components/companyProfile/SectionStatusIcon";
import CrossChecks from "../components/CrossChecks";
import { ATTENDANCE_MODES, SECTIONS, blockingItems, checkSection } from "../formModel";
import { STATUS_ICON } from "./statusIcon";

const text = (value) => String(value ?? "").trim();
const join = (...parts) => parts.map(text).filter(Boolean).join(" ");
const address = (a) => [a.line1, a.line2, a.locality, a.city, a.district, a.state, a.pin].map(text).filter(Boolean).join(", ");
const maskTail = (value, keep = 4) => (text(value) ? `•••• ${text(value).slice(-keep)}` : "");

const summary = (key, form, { files, photo, managerName }) => {
  const { personal, identity, contact, job, bank, statutory, education, login, attendance } = form;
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
        ["Aadhaar", identity.aadhaarLast4 ? `XXXX XXXX ${identity.aadhaarLast4}` : ""],
        ["PAN", identity.panNumber],
      ];
    case "contact":
      return [
        ["Mobile", contact.phone],
        ["Personal email", contact.personalEmail],
        ["Current address", address(contact.current)],
        ["Permanent address", contact.permanentSame ? "Same as current" : address(contact.permanent)],
        ["Emergency contact", join(contact.emergency.name, contact.emergency.relationship && `(${contact.emergency.relationship})`, contact.emergency.phone)],
      ];
    case "job":
      return [
        ["Employee ID", job.employeeId],
        ["Joining", job.joiningDate],
        ["Type", job.employmentType],
        ["Department", job.department],
        ["Designation", job.designation],
        ["Manager", managerName],
        ["Salary", text(job.salary) ? `₹${Number(job.salary).toLocaleString("en-IN")}` : ""],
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
        ["Qualifications", education.notApplicable ? "Not applicable" : education.items.map((item) => text(item.qualification)).filter(Boolean).join(", ")],
        ["Previous company", education.previous.companyName],
      ];
    case "documents":
      return [
        ["Photo", photo ? photo.name : ""],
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

// 9 Review & create: a card per section, and what still blocks creating.
export default function ReviewSection({ form, statuses, ctx, onEdit, managerName }) {
  const blocking = blockingItems(form, ctx);

  return (
    <div className="space-y-4">
      {blocking.length > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          <p className="font-medium">Before you can create the employee</p>
          <ul className="mt-1 space-y-1">
            {blocking.map((entry) => (
              <li key={entry.section}>
                <button type="button" className="font-medium underline" onClick={() => onEdit(entry.section)}>
                  {entry.title}
                </button>
                : {entry.items.join("; ")}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          Everything required is filled in. Check the details, then create the employee.
        </p>
      )}

      <CrossChecks form={form} />

      <div className="grid gap-4 md:grid-cols-2">
        {SECTIONS.filter((section) => section.key !== "review").map((section) => {
          const rows = summary(section.key, form, { ...ctx, managerName }).filter(([, value]) => text(value));
          const missing = checkSection(form, section.key, ctx).missing.length;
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
