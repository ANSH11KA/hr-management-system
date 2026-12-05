import { useEffect, useState } from "react";
import { KeyRound, Plus, Trash2 } from "lucide-react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import { formatBytes } from "../../../../../components/form/uploadLimits";
import StatusBadge from "../../../../../components/shared/StatusBadge";
import Alert from "../../../../../components/shared/Alert";
import { errMsg } from "../../../../../api";
import DocumentButton from "./DocumentButton";
import useSectionBridge from "../../../hooks/useSectionBridge";
import {
  getSignatorySection,
  saveSignatorySection,
  serverFieldErrors,
  uploadCompanyDocument,
} from "../../../services/companyProfileService";
import { DSC_PORTALS, DSC_TYPES, SIGNATORY_DESIGNATIONS, labelOf } from "../../../config/companyOptions";
import { validateEmail, validateMobile, validateSignatoryPan } from "../../../utils/companyValidators.js";

// 06 Signatories & DSC (spec §4/06). Cards; the whole list saves with
// "Save section". PANs are only ever shown masked; blank keeps the stored one.

const EXPIRY_WARNING_DAYS = 30;
const newKey = () => crypto.randomUUID();

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date()
  );

const daysUntil = (date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  const utc = (value) => Date.UTC(...value.split("-").map((part, index) => Number(part) - (index === 1 ? 1 : 0)));
  return Math.round((utc(date) - utc(todayIst())) / 86400000);
};

const formatDate = (value) => {
  if (!value) return "—";
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
};

const initials = (name) =>
  String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

const toRow = (signatory = {}) => ({
  key: signatory._id || newKey(),
  _id: signatory._id,
  name: signatory.name || "",
  designation: signatory.designation || "director",
  din: signatory.din || "",
  pan: "",
  panMasked: signatory.panMasked || "",
  clearPan: false,
  officialEmail: signatory.officialEmail || "",
  mobile: signatory.mobile || "",
  dscType: signatory.dscType || "",
  dscCertificateNo: signatory.dscCertificateNo || "",
  dscIssuedOn: signatory.dscIssuedOn || "",
  dscValidTill: signatory.dscValidTill || "",
  dscPortals: signatory.dscPortals || [],
  authorisationDocument: signatory.authorisationDocument || null,
  file: null,
});

const payload = (row) => ({
  _id: row._id,
  name: row.name.trim(),
  designation: row.designation,
  din: row.din.trim(),
  pan: row.pan.trim(),
  clearPan: row.clearPan,
  officialEmail: row.officialEmail.trim(),
  mobile: row.mobile.trim(),
  dscType: row.dscType,
  dscCertificateNo: row.dscCertificateNo.trim(),
  dscIssuedOn: row.dscIssuedOn,
  dscValidTill: row.dscValidTill,
  dscPortals: row.dscPortals,
  authorisationDocument: row.authorisationDocument?._id || row.authorisationDocument || null,
});

const validate = (rows) => {
  const errors = {};
  rows.forEach((row, index) => {
    const key = (field) => `signatories.${index}.${field}`;
    if (!row.name.trim()) errors[key("name")] = "Enter the signatory's name.";
    if (row.din.trim() && !/^\d{8}$/.test(row.din.trim())) errors[key("din")] = "DIN / DPIN must be 8 digits.";
    const pan = validateSignatoryPan(row.pan, row.designation);
    if (!pan.ok) errors[key("pan")] = pan.error;
    const email = validateEmail(row.officialEmail);
    if (!email.ok) errors[key("officialEmail")] = email.error;
    const mobile = validateMobile(row.mobile);
    if (!mobile.ok) errors[key("mobile")] = mobile.error;
    if (row.dscIssuedOn && row.dscValidTill && row.dscValidTill <= row.dscIssuedOn) {
      errors[key("dscValidTill")] = "Valid till must be after the issue date.";
    }
  });
  return errors;
};

function ExpiryBadge({ date }) {
  const days = daysUntil(date);
  if (days === null) return <StatusBadge value="no_dsc" label="No DSC" tone="neutral" />;
  if (days < 0) return <StatusBadge value="expired" label="DSC expired" tone="danger" />;
  if (days <= EXPIRY_WARNING_DAYS) {
    return <StatusBadge value="expiring" label={days === 0 ? "Expires today" : `Expires in ${days} day${days === 1 ? "" : "s"}`} tone="warn" />;
  }
  return <StatusBadge value="valid" label="DSC valid" tone="ok" />;
}

function Fact({ label, children, mono }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`truncate text-sm text-slate-800 ${mono ? "font-mono text-[13px]" : ""}`}>{children || "—"}</dd>
    </div>
  );
}

function SignatoryCard({ row, companyId, onEdit, onError }) {
  const days = daysUntil(row.dscValidTill);
  const renew = days !== null && days <= EXPIRY_WARNING_DAYS;

  return (
    <article className="card flex flex-col gap-4 p-5" aria-label={row.name}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-indigo-50 text-sm font-semibold text-indigo-700"
        >
          {initials(row.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{row.name}</p>
          <p className="text-xs text-slate-500">{labelOf(SIGNATORY_DESIGNATIONS, row.designation)}</p>
        </div>
        <ExpiryBadge date={row.dscValidTill} />
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
        <Fact label="PAN" mono>
          {row.panMasked}
        </Fact>
        <Fact label="DIN / DPIN" mono>
          {row.din}
        </Fact>
        <Fact label="Official email">{row.officialEmail}</Fact>
        <Fact label="Mobile" mono>
          {row.mobile}
        </Fact>
        <Fact label="DSC type">{labelOf(DSC_TYPES, row.dscType)}</Fact>
        <Fact label="Certificate no." mono>
          {row.dscCertificateNo}
        </Fact>
        <Fact label="Issued on">{row.dscIssuedOn && formatDate(row.dscIssuedOn)}</Fact>
        <Fact label="Valid till">{row.dscValidTill && formatDate(row.dscValidTill)}</Fact>
      </dl>

      <div>
        <p className="mb-1.5 text-xs text-slate-500">DSC registered on</p>
        {row.dscPortals.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {row.dscPortals.map((portal) => (
              <li key={portal} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">
                {labelOf(DSC_PORTALS, portal)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-400">Not recorded</p>
        )}
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <DocumentButton companyId={companyId} document={row.authorisationDocument} label="Authorisation" onError={onError} />
        {row.file && <span className="text-xs text-slate-500">New file: {row.file.name} (uploads on save)</span>}
        <span className="flex-1" />
        <button type="button" className={`${renew ? "btn-primary" : "btn-secondary"} h-9 px-3 text-sm`} onClick={onEdit}>
          {renew ? "Renew DSC" : "Edit"}
        </button>
      </div>
    </article>
  );
}

function SignatoryForm({ row, index, errors, onChange, onRemove, onDone }) {
  const err = (field) => errors[`signatories.${index}.${field}`];
  const set = (name, value) => onChange(index, { [name]: value });

  return (
    <article className="card col-span-full space-y-5 p-6" aria-label={row.name ? `Edit ${row.name}` : "New signatory"}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-slate-900">{row.name || "New signatory"}</h3>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-red-700"
          onClick={() => onRemove(index)}
        >
          <Trash2 size={15} aria-hidden="true" /> Remove
        </button>
      </div>

      <FieldGrid>
        <FormField field={{ name: "name", label: "Name", required: true, maxLength: 120 }} value={row.name} error={err("name")} onChange={set} />
        <FormField
          field={{ name: "designation", label: "Designation", kind: "select", required: true, options: SIGNATORY_DESIGNATIONS }}
          value={row.designation}
          error={err("designation")}
          onChange={set}
        />
        <FormField
          field={{ name: "din", label: "DIN / DPIN", mono: true, maxLength: 8, inputMode: "numeric" }}
          value={row.din}
          error={err("din")}
          onChange={set}
        />
        <FormField
          field={{
            name: "pan",
            label: "PAN",
            mono: true,
            maxLength: 10,
            autoComplete: "off",
            placeholder: row.panMasked && !row.clearPan ? row.panMasked : "ABCPA1234F",
            hint: row.panMasked && !row.clearPan ? "Leave blank to keep the saved PAN." : undefined,
          }}
          value={row.pan}
          error={err("pan")}
          onChange={(name, value) => set(name, value.toUpperCase())}
        />
        <FormField
          field={{ name: "officialEmail", label: "Official email", kind: "email" }}
          value={row.officialEmail}
          error={err("officialEmail")}
          onChange={set}
        />
        <FormField
          field={{ name: "mobile", label: "Mobile", kind: "tel", inputMode: "tel" }}
          value={row.mobile}
          error={err("mobile")}
          onChange={set}
        />
      </FieldGrid>

      <h4 className="flex items-center gap-2 border-t border-slate-100 pt-4 text-sm font-semibold text-slate-900">
        <KeyRound size={16} className="text-indigo-600" aria-hidden="true" />
        Digital signature certificate
      </h4>
      <FieldGrid>
        <FormField
          field={{ name: "dscType", label: "DSC type", kind: "select", options: DSC_TYPES, placeholder: "No DSC" }}
          value={row.dscType}
          onChange={set}
        />
        <FormField
          field={{ name: "dscCertificateNo", label: "Certificate no.", mono: true, maxLength: 60 }}
          value={row.dscCertificateNo}
          onChange={set}
        />
        <FormField
          field={{ name: "dscIssuedOn", label: "Issue date", kind: "date" }}
          value={row.dscIssuedOn}
          error={err("dscIssuedOn")}
          onChange={set}
        />
        <FormField
          field={{ name: "dscValidTill", label: "Valid till", kind: "date" }}
          value={row.dscValidTill}
          error={err("dscValidTill")}
          onChange={set}
        />
        <FormField
          field={{ name: "dscPortals", label: "DSC registered on", kind: "chips", options: DSC_PORTALS, fullWidth: true }}
          value={row.dscPortals}
          onChange={set}
        />
        <FormField
          field={{ name: "authorisationDocument", label: "Authorisation document (board resolution or letter)", kind: "file", fullWidth: true }}
          value={
            row.file ||
            (row.authorisationDocument && {
              name: row.authorisationDocument.file?.originalName || "Uploaded file",
              meta: formatBytes(row.authorisationDocument.file?.size),
            })
          }
          error={err("authorisationDocument")}
          fileProps={{ compact: true }}
          onChange={(name, file) => set("file", file)}
        />
      </FieldGrid>

      <div className="flex justify-end border-t border-slate-100 pt-4">
        <button type="button" className="btn-secondary h-10" onClick={onDone}>
          Done
        </button>
      </div>
    </article>
  );
}

export default function SignatorySection({ company, setDirty, registerActions }) {
  const [baseline, setBaseline] = useState(null);
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(() => new Set());
  const [errors, setErrors] = useState({});
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let ignore = false;
    getSignatorySection(company._id)
      .then((data) => {
        if (ignore) return;
        const next = data.signatories.map(toRow);
        setBaseline(next);
        setRows(next);
      })
      .catch((error) => !ignore && setLoadError(errMsg(error)));
    return () => {
      ignore = true;
    };
  }, [company._id]);

  const dirty =
    Boolean(baseline) &&
    (JSON.stringify(rows.map(payload)) !== JSON.stringify(baseline.map(payload)) || rows.some((row) => row.file));

  const update = (index, patch) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    setErrors((current) => {
      const next = { ...current };
      for (const field of Object.keys(patch)) delete next[`signatories.${index}.${field}`];
      return next;
    });
  };

  const remove = (index) => {
    setRows((current) => current.filter((_, i) => i !== index));
    setErrors({});
  };

  const add = () => {
    const row = toRow();
    setRows((current) => [...current, row]);
    setEditing((current) => new Set(current).add(row.key));
  };

  const toggleEdit = (key, open) =>
    setEditing((current) => {
      const next = new Set(current);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });

  const save = async () => {
    const validation = validate(rows);
    if (Object.keys(validation).length) {
      setErrors(validation);
      setEditing(new Set(rows.filter((row, index) => Object.keys(validation).some((key) => key.startsWith(`signatories.${index}.`))).map((row) => row.key)));
      throw new Error("Please fix the highlighted fields.");
    }

    try {
      // Upload new authorisation documents first; the save stores their ids.
      const uploaded = [];
      for (const row of rows) {
        if (!row.file) {
          uploaded.push(row);
          continue;
        }
        const document = await uploadCompanyDocument(company._id, row.file, { category: "board_resolution" });
        uploaded.push({ ...row, file: null, authorisationDocument: document });
      }
      setRows(uploaded);

      const result = await saveSignatorySection(company._id, { signatories: uploaded.map(payload) });
      const next = result.signatories.map(toRow);
      setBaseline(next);
      setRows(next);
      setEditing(new Set());
      setErrors({});
      return result.company;
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) {
        setErrors(fields);
        setEditing(new Set(rows.map((row) => row.key)));
      }
      throw error;
    }
  };

  const cancel = () => {
    setRows(baseline || []);
    setEditing(new Set());
    setErrors({});
  };

  useSectionBridge({ dirty, save, cancel, setDirty, registerActions });

  if (loadError) return <Alert msg={{ type: "error", text: loadError }} />;
  if (!baseline) {
    return (
      <p className="card p-6 text-sm text-slate-500" role="status">
        Loading signatories…
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <Alert msg={notice} />

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(320px,1fr))]">
        {rows.map((row, index) =>
          editing.has(row.key) ? (
            <SignatoryForm
              key={row.key}
              row={row}
              index={index}
              errors={errors}
              onChange={update}
              onRemove={remove}
              onDone={() => toggleEdit(row.key, false)}
            />
          ) : (
            <SignatoryCard
              key={row.key}
              row={row}
              companyId={company._id}
              onEdit={() => toggleEdit(row.key, true)}
              onError={(text) => setNotice({ type: "error", text })}
            />
          )
        )}

        <button
          type="button"
          onClick={add}
          className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-sm font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-700"
        >
          <Plus size={20} aria-hidden="true" />
          Add signatory
        </button>
      </div>

      <p className="text-xs text-slate-500">
        Private keys stay on the signatory's USB token and are never stored here. Changes are kept when you click Done;
        use Save section to store them.
      </p>
    </div>
  );
}
