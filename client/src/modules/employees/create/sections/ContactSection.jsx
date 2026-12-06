import AddressFields from "../../../../components/form/AddressFields";
import FormField, { FieldGrid } from "../../../../components/form/FormField";
import { SectionCard, StillNeeded } from "./SectionCard";

// 3 Contact & address. Addresses use the shared <AddressFields> (PIN first,
// which fills state, district and city).
export default function ContactSection({ form, update, check }) {
  const { contact } = form;
  const field = (path, name, label, extra = {}) => (
    <FormField
      id={`contact-${path.replace(/\./g, "-")}`}
      field={{ name, label, ...extra }}
      value={path.split(".").reduce((value, key) => value?.[key], contact)}
      error={check.errors[`contact.${path}`]}
      onChange={(_, value) => update(`contact.${path}`, value)}
    />
  );
  return (
    <div className="space-y-4">
      <SectionCard title="Contact">
        <FieldGrid>
          {field("phone", "phone", "Mobile number", { kind: "tel", required: true, inputMode: "numeric", autoComplete: "off" })}
          {field("alternatePhone", "alternatePhone", "Alternate number", { kind: "tel", inputMode: "numeric", autoComplete: "off" })}
          {field("personalEmail", "personalEmail", "Personal email", { kind: "email", autoComplete: "off", hint: "The login email is set under Login & attendance." })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Current address" description="Start with the PIN code.">
        <AddressFields
          idPrefix="current-address"
          value={contact.current}
          onChange={(key, value) => update(`contact.current.${key}`, value)}
        />
      </SectionCard>

      <SectionCard title="Permanent address">
        <FormField
          id="contact-permanentSame"
          field={{ name: "permanentSame", label: "Same as the current address", kind: "checkbox" }}
          value={contact.permanentSame}
          onChange={(_, value) => update("contact.permanentSame", Boolean(value))}
        />
        {!contact.permanentSame && (
          <AddressFields
            idPrefix="permanent-address"
            value={contact.permanent}
            onChange={(key, value) => update(`contact.permanent.${key}`, value)}
          />
        )}
      </SectionCard>

      <SectionCard title="Emergency contact">
        <FieldGrid>
          {field("emergency.name", "name", "Name", { autoComplete: "off" })}
          {field("emergency.relationship", "relationship", "Relationship", { size: "s" })}
          {field("emergency.phone", "emergencyPhone", "Phone", { kind: "tel", inputMode: "numeric" })}
        </FieldGrid>
      </SectionCard>

      <StillNeeded check={check} />
    </div>
  );
}
