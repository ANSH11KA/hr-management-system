import { KeyRound } from "lucide-react";

import FormField, { FieldGrid } from "../../../../components/form/FormField";
import { ATTENDANCE_MODES, CONSENT_METHODS } from "../formModel";
import { SectionCard, StillNeeded } from "./SectionCard";

const usesBiometric = (mode) => mode === "biometric" || mode === "web_and_biometric";

// 8 Login & attendance. HR never types a password: creating the employee
// returns a one-time set-password link.
export default function LoginSection({ form, update, check, today }) {
  const { login, attendance } = form;

  const field = (group, name, label, extra = {}) => (
    <FormField
      id={`${group}-${name}`}
      field={{ name, label, ...extra }}
      value={form[group][name]}
      error={check.errors[`${group}.${name}`]}
      onChange={(_, value) => update(`${group}.${name}`, value)}
    />
  );

  return (
    <div className="space-y-4">
      <SectionCard title="Login" aside={<KeyRound size={18} className="text-slate-400" aria-hidden="true" />}>
        <FieldGrid>
          {field("login", "email", "Login email", { kind: "email", required: true, autoComplete: "off" })}
          {field("login", "role", "Access", {
            kind: "select",
            options: [
              { value: "employee", label: "Employee" },
              { value: "manager", label: "Manager" },
            ],
            size: "s",
          })}
        </FieldGrid>
        <p className="text-sm text-slate-600">
          No password is set here. After you create the employee you get a one-time link (valid 72 hours) for them to set their own password.
          {login.email && form.contact.personalEmail && login.email.trim().toLowerCase() !== form.contact.personalEmail.trim().toLowerCase()
            ? ` Send it to ${form.contact.personalEmail.trim()} or another channel you trust.`
            : ""}
        </p>
      </SectionCard>

      <SectionCard title="Attendance" description="How this employee records attendance.">
        <FieldGrid>{field("attendance", "mode", "Attendance mode", { kind: "select", options: ATTENDANCE_MODES, size: "l" })}</FieldGrid>

        {usesBiometric(attendance.mode) && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm text-slate-700">
              Biometric attendance needs the employee's written consent before they are enrolled on the machine. Record it here.
            </p>
            <FieldGrid>
              {field("attendance", "consentGiven", "The employee has given consent", { kind: "checkbox", required: true })}
              {field("attendance", "consentDate", "Consent date", { kind: "date", required: true, max: today })}
              {field("attendance", "consentMethod", "How consent was given", {
                kind: "select",
                required: true,
                options: [{ value: "", label: "Select" }, ...CONSENT_METHODS],
                size: "l",
              })}
              {field("attendance", "deviceUserId", "Machine user ID", {
                size: "s",
                mono: true,
                maxLength: 32,
                hint: "The enrolment number on the machine, if already enrolled.",
              })}
            </FieldGrid>
          </div>
        )}
      </SectionCard>

      <StillNeeded check={check} />
    </div>
  );
}
