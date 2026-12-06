import { FieldGrid } from "../../../../components/form/FormField";
import { BLOOD_GROUPS, GENDERS, MARITAL_STATUSES } from "../formModel";
import Field from "./Field";
import { SectionCard, StillNeeded } from "./SectionCard";

// 2 Personal
export default function PersonalSection({ bind, needed }) {
  const field = (name, label, extra = {}) => <Field bind={bind} path={`personal.${name}`} label={label} {...extra} />;

  return (
    <div className="space-y-4">
      <SectionCard title="Name" description="As on the Aadhaar or PAN. Reading either card under Identity fills and verifies these.">
        <FieldGrid>
          {field("firstName", "First name", { size: "m" })}
          {field("middleName", "Middle name", { size: "m" })}
          {field("lastName", "Last name", { size: "m" })}
          {field("fatherName", "Father's name", { size: "l" })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Personal details">
        <FieldGrid>
          {field("dateOfBirth", "Date of birth", { kind: "date" })}
          {field("gender", "Gender", { kind: "select", options: [{ value: "", label: "Select" }, ...GENDERS], size: "s" })}
          {field("maritalStatus", "Marital status", { kind: "select", options: [{ value: "", label: "Select" }, ...MARITAL_STATUSES], size: "s" })}
          {field("bloodGroup", "Blood group", { kind: "select", options: [{ value: "", label: "Select" }, ...BLOOD_GROUPS], size: "xs" })}
          {field("nationality", "Nationality", { size: "s" })}
        </FieldGrid>
      </SectionCard>

      <StillNeeded items={needed} />
    </div>
  );
}
