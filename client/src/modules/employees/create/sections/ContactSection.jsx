import AddressFields from "../../../../components/form/AddressFields";
import FormField, { FieldGrid } from "../../../../components/form/FormField";
import Field from "./Field";
import { EmergencyContactsEditor } from "../../../../components/employeeBackground/BackgroundEditors";
import { SectionCard, StillNeeded } from "./SectionCard";

// 3 Contact & address. Addresses use the shared <AddressFields> (PIN first,
// which fills state, district and city).
export default function ContactSection({ form, bind, update, needed }) {
  const { contact } = form;
  const field = (path, name, label, extra = {}) => <Field bind={bind} path={`contact.${path}`} label={label} {...extra} />;
  // AddressFields: the error (after blur), the mark and blur of each part.
  const addressProps = (prefix) => ({
    error: (key) => bind(`contact.${prefix}.${key}`).error,
    fieldProps: (key) => {
      const b = bind(`contact.${prefix}.${key}`);
      return { mark: b.mark, onBlur: b.onBlur };
    },
  });
  return (
    <div className="space-y-4">
      <SectionCard title="Contact">
        <FieldGrid>
          {field("phone", "phone", "Mobile number", { kind: "tel", placeholder: "10 digits" })}
          {field("alternatePhone", "alternatePhone", "Alternate number", { kind: "tel" })}
          {field("personalEmail", "personalEmail", "Personal email", { kind: "email", hint: "The login email is set under Access." })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Current address" description="Start with the PIN code.">
        <AddressFields
          idPrefix="f-contact-current"
          value={contact.current}
          onChange={(key, value) => bind(`contact.current.${key}`).onChange(value)}
          {...addressProps("current")}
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
            idPrefix="f-contact-permanent"
            value={contact.permanent}
            onChange={(key, value) => bind(`contact.permanent.${key}`).onChange(value)}
            {...addressProps("permanent")}
          />
        )}
      </SectionCard>

      <SectionCard title="Emergency contacts" description="The first is required. The two numbers must differ, and neither can be the employee's own.">
        <EmergencyContactsEditor background={form.background} bind={(path) => bind(`background.${path}`)} />
      </SectionCard>

      <StillNeeded items={needed} />
    </div>
  );
}
