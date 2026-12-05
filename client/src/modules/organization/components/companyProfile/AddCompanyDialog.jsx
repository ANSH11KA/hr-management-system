import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import { FormFields } from "../../../../components/form/FormField";
import { ENTITY_TYPES } from "../../config/companyOptions";
import { createCompany } from "../../services/organizationService";
import { errMsg } from "../../../../api";

const FIELDS = [
  { name: "name", label: "Display name", kind: "text", required: true, fullWidth: true, maxLength: 180, placeholder: "e.g. Acme Technologies" },
  { name: "entityType", label: "Type of entity", kind: "select", required: true, fullWidth: true, options: ENTITY_TYPES },
];

// Creates a minimal company (display name + entity type).
// onCreated(company) is called with the new record.
export default function AddCompanyDialog({ onClose, onCreated }) {
  const dialogRef = useRef(null);
  const [values, setValues] = useState({ name: "", entityType: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const handleChange = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();

    const nextErrors = {};
    if (!values.name.trim()) nextErrors.name = "Enter the company's display name.";
    if (!values.entityType) nextErrors.entityType = "Select the type of entity.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    try {
      setSaving(true);
      setFormError("");
      const { company } = await createCompany({ name: values.name.trim(), entityType: values.entityType });
      onCreated(company);
    } catch (error) {
      setFormError(errMsg(error));
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="add-company-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
      className="m-auto w-[calc(100%-32px)] max-w-md rounded-xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/40"
    >
      <form onSubmit={submit} noValidate>
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="add-company-title" className="text-lg font-semibold text-slate-900">
            Add company
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <p className="text-sm text-slate-600">
            Start with the basics. You'll fill in the rest of the profile section by section.
          </p>
          <FormFields fields={FIELDS} values={values} errors={errors} onChange={handleChange} idPrefix="add-company" />
          {formError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {formError}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Creating…" : "Create and continue"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
