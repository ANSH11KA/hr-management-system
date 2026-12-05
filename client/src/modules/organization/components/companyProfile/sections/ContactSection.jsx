import { useState } from "react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import useSectionBridge from "../../../hooks/useSectionBridge";
import { saveContactSection, serverFieldErrors } from "../../../services/companyProfileService";
import { validateEmail, validatePhone, validateWebsite } from "../../../utils/companyValidators.js";

// 07 Contact info (spec §4/07). Stored on Company; contactEmail, phone and
// website are the existing fields.

const fromCompany = (company) => ({
  contactEmail: company.contactEmail || "",
  hrEmail: company.hrEmail || "",
  financeEmail: company.financeEmail || "",
  payrollEmail: company.payrollEmail || "",
  phone: company.phone || "",
  alternatePhone: company.alternatePhone || "",
  website: company.website || "",
  fax: company.fax || "",
  primaryName: company.primaryContact?.name || "",
  primaryDesignation: company.primaryContact?.designation || "",
});

const validate = (values) => {
  const errors = {};
  for (const field of ["contactEmail", "hrEmail", "financeEmail", "payrollEmail"]) {
    const result = validateEmail(values[field]);
    if (!result.ok) errors[field] = result.error;
  }
  for (const field of ["phone", "alternatePhone", "fax"]) {
    const result = validatePhone(values[field]);
    if (!result.ok) errors[field] = result.error;
  }
  const website = validateWebsite(values.website);
  if (!website.ok) errors.website = website.error;
  return errors;
};

const Card = ({ id, title, children }) => (
  <section aria-labelledby={id} className="card space-y-5 p-6">
    <h3 id={id} className="text-base font-semibold text-slate-900">
      {title}
    </h3>
    <FieldGrid>{children}</FieldGrid>
  </section>
);

export default function ContactSection({ company, setDirty, registerActions }) {
  const [baseline, setBaseline] = useState(() => fromCompany(company));
  const [values, setValues] = useState(baseline);
  const [errors, setErrors] = useState({});

  const dirty = JSON.stringify(values) !== JSON.stringify(baseline);

  const setField = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const save = async () => {
    const validation = validate(values);
    if (Object.keys(validation).length) {
      setErrors(validation);
      throw new Error("Please fix the highlighted fields.");
    }
    try {
      const updated = await saveContactSection(company._id, {
        contactEmail: values.contactEmail,
        hrEmail: values.hrEmail,
        financeEmail: values.financeEmail,
        payrollEmail: values.payrollEmail,
        phone: values.phone,
        alternatePhone: values.alternatePhone,
        website: values.website,
        fax: values.fax,
        primaryContact: { name: values.primaryName, designation: values.primaryDesignation },
      });
      const next = fromCompany(updated);
      setBaseline(next);
      setValues(next);
      setErrors({});
      return updated;
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) setErrors(fields);
      throw error;
    }
  };

  const cancel = () => {
    setValues(baseline);
    setErrors({});
  };

  useSectionBridge({ dirty, save, cancel, setDirty, registerActions });

  const field = (config) => (
    <FormField key={config.name} field={config} value={values[config.name]} error={errors[config.name]} onChange={setField} />
  );

  return (
    <div className="space-y-6">
      <Card id="contact-mail" title="Mailboxes">
        {field({ name: "contactEmail", label: "Official email", kind: "email", required: true, autoComplete: "off" })}
        {field({ name: "hrEmail", label: "HR email", kind: "email", required: true, autoComplete: "off" })}
        {field({ name: "financeEmail", label: "Finance / accounts email", kind: "email", autoComplete: "off" })}
        {field({ name: "payrollEmail", label: "Payroll email", kind: "email", autoComplete: "off" })}
      </Card>

      <Card id="contact-phone" title="Phone & web">
        {field({ name: "phone", label: "Official phone", kind: "tel", required: true })}
        {field({ name: "alternatePhone", label: "Alternate phone", kind: "tel" })}
        {field({ name: "website", label: "Website", kind: "url", placeholder: "https://example.com" })}
        {field({ name: "fax", label: "Fax", kind: "tel", hint: "Optional." })}
      </Card>

      <Card id="contact-primary" title="Primary contact">
        {field({ name: "primaryName", label: "Name", required: true, maxLength: 120 })}
        {field({ name: "primaryDesignation", label: "Designation", required: true, maxLength: 120 })}
      </Card>
    </div>
  );
}
