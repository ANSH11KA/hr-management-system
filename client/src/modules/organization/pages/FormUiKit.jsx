import { useState } from "react";

import FormField, { FieldGrid } from "../../../components/form/FormField";
import FileDrop from "../../../components/form/FileDrop";
import ChipFilter from "../../../components/form/ChipFilter";
import DataTable from "../../../components/form/DataTable";
import InfoBanner from "../../../components/form/InfoBanner";
import StatusBadge from "../../../components/shared/StatusBadge";
import { ENTITY_TYPES } from "../config/companyOptions";

// Development-only gallery of the shared form components (route is
// registered only when import.meta.env.DEV). Not linked from the nav.

const FIELDS = [
  { name: "displayName", label: "Display name", kind: "text", required: true },
  { name: "entityType", label: "Type of entity", kind: "select", required: true, options: ENTITY_TYPES },
  { name: "cin", label: "CIN", kind: "text", required: true, ocr: true, mono: true, hint: "Format looks right", hintTone: "ok" },
  { name: "pan", label: "PAN", kind: "text", required: true, ocr: true, mono: true },
  { name: "readonlyCin", label: "CIN (from Basic info)", kind: "text", readOnly: true, mono: true },
  { name: "incorporated", label: "Date of incorporation", kind: "date", required: true, ocr: true },
  { name: "email", label: "Official email", kind: "email", required: true },
  { name: "phone", label: "Official phone", kind: "tel", hint: "Licence expires in 12 days", hintTone: "warn" },
  { name: "website", label: "Website", kind: "url", placeholder: "https://" },
  { name: "account", label: "Account number", kind: "secret", required: true, inputMode: "numeric" },
  { name: "primary", label: "Primary account", kind: "checkbox" },
  {
    name: "purpose",
    label: "Purpose",
    kind: "chips",
    fullWidth: true,
    options: ["Salary disbursement", "Business operations", "Tax payments", "Vendor payments", "Other"],
  },
  { name: "proof", label: "Registration proof", kind: "file", required: true, ocr: true, fullWidth: true },
  { name: "description", label: "Company description", kind: "textarea", fullWidth: true, hint: "Shown on offer letters." },
];

const ROWS = [
  { _id: "1", type: "GSTIN", number: "27AAPFU0939F1ZV", state: "Maharashtra", status: "active", validTill: "—" },
  { _id: "2", type: "PF establishment", number: "MHBAN0012345000", state: "Maharashtra", status: "applied", validTill: "—" },
  { _id: "3", type: "Shops & Establishment", number: "2731000317012345", state: "Maharashtra", status: "expiring", validTill: "28 Dec 2026" },
];

const TONE_SAMPLES = [
  "complete",
  "needs_attention",
  "not_started",
  "verified",
  "pending_approval",
  "expiring",
  "expired",
  "applied",
  "not_applicable",
  "Approved",
  "Pending",
  "Rejected",
];

export default function FormUiKit() {
  const [values, setValues] = useState({
    cin: "U72900MH2019PTC123456",
    readonlyCin: "U72900MH2019PTC123456",
    pan: "AAPCA1234",
    purpose: ["Salary disbursement"],
  });
  const [chip, setChip] = useState("all");
  const [files, setFiles] = useState([]);

  const onChange = (name, value) => setValues((current) => ({ ...current, [name]: value }));

  return (
    <div className="mx-auto max-w-[1100px] space-y-8">
      <div>
        <h1 className="page-title">Form components</h1>
        <p className="mt-1 text-sm text-slate-500">Development preview of the Company Profile building blocks.</p>
      </div>

      <section className="card space-y-5 p-6">
        <h2 className="text-lg font-semibold text-slate-900">FormField</h2>
        <FieldGrid>
          {FIELDS.map((field) => (
            <FormField
              key={field.name}
              field={field}
              value={values[field.name]}
              onChange={onChange}
              error={field.name === "pan" ? "PAN must be 10 characters, e.g. AAPCA1234F." : undefined}
            />
          ))}
        </FieldGrid>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="text-lg font-semibold text-slate-900">FileDrop (multiple, large)</h2>
        <FileDrop id="kit-documents" large multiple value={files} onChange={setFiles} prompt="Drop company documents here" />
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="text-lg font-semibold text-slate-900">InfoBanner</h2>
        <InfoBanner>Passwords are not stored. OTPs go to the registered mobile, and every view is logged.</InfoBanner>
        <InfoBanner variant="warning" title="Maker-checker">
          New or changed accounts stay pending until a second person approves them and the penny-drop check passes.
        </InfoBanner>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="text-lg font-semibold text-slate-900">StatusBadge</h2>
        <div className="flex flex-wrap gap-2">
          {TONE_SAMPLES.map((status) => (
            <StatusBadge key={status} value={status} />
          ))}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="space-y-4 p-6 pb-4">
          <h2 className="text-lg font-semibold text-slate-900">ChipFilter + DataTable</h2>
          <ChipFilter
            label="Registration type"
            value={chip}
            onChange={setChip}
            options={[
              { value: "all", label: "All", count: 3 },
              { value: "gst", label: "GST", count: 1 },
              { value: "pf", label: "PF", count: 1 },
              { value: "esic", label: "ESIC", count: 0 },
              { value: "pt", label: "PT", count: 0 },
              { value: "se", label: "S&E", count: 1 },
              { value: "lwf", label: "LWF", count: 0 },
            ]}
          />
        </div>
        <DataTable
          caption="Sample registrations"
          columns={[
            { key: "type", header: "Registration type" },
            { key: "number", header: "Number", mono: true },
            { key: "state", header: "State" },
            { key: "validTill", header: "Valid till" },
            { key: "status", header: "Status", render: (row) => <StatusBadge value={row.status} tone={row.status === "active" ? "ok" : undefined} /> },
          ]}
          rows={ROWS}
        />
      </section>
    </div>
  );
}
