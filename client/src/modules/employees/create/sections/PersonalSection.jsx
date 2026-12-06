import FormField, { FieldGrid } from "../../../../components/form/FormField";
import { BLOOD_GROUPS, GENDERS, MARITAL_STATUSES } from "../formModel";
import { SectionCard, StillNeeded } from "./SectionCard";

// 1 Personal
export default function PersonalSection({ form, update, check }) {
  const { personal } = form;
  const field = (name, label, extra = {}) => (
    <FormField
      id={`personal-${name}`}
      field={{ name, label, ...extra }}
      value={personal[name]}
      error={check.errors[`personal.${name}`]}
      onChange={(_, value) => update(`personal.${name}`, value)}
    />
  );

  return (
    <div className="space-y-4">
      <SectionCard title="Name" description="As on the Aadhaar or PAN. Reading either card under Identity fills these.">
        <FieldGrid>
          {field("firstName", "First name", { required: true, size: "m", autoComplete: "off" })}
          {field("middleName", "Middle name", { size: "m", autoComplete: "off" })}
          {field("lastName", "Last name", { required: true, size: "m", autoComplete: "off" })}
          {field("fatherName", "Father's name", { size: "l", autoComplete: "off" })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Personal details">
        <FieldGrid>
          {field("dateOfBirth", "Date of birth", { kind: "date", required: true })}
          {field("gender", "Gender", { kind: "select", required: true, options: [{ value: "", label: "Select" }, ...GENDERS], size: "s" })}
          {field("maritalStatus", "Marital status", { kind: "select", options: [{ value: "", label: "Select" }, ...MARITAL_STATUSES], size: "s" })}
          {field("bloodGroup", "Blood group", { kind: "select", options: [{ value: "", label: "Select" }, ...BLOOD_GROUPS], size: "xs" })}
          {field("nationality", "Nationality", { size: "s" })}
        </FieldGrid>
      </SectionCard>

      <StillNeeded check={check} />
    </div>
  );
}
