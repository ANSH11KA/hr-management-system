import { useEffect, useMemo, useState } from "react";
import { KeyRound, Plus, Trash2, X } from "lucide-react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import { formatBytes } from "../../../../../components/form/uploadLimits";
import Alert from "../../../../../components/shared/Alert";
import { errMsg } from "../../../../../api";
import { useAuth } from "../../../../../hooks/useAuth";
import DocumentButton from "./DocumentButton";
import DscCard, { CustodyBadge, ExpiryBadge } from "./DscCard";
import { EXPIRY_WARNING_DAYS, daysUntil } from "../../../utils/dscDisplay";
import useSectionBridge from "../../../hooks/useSectionBridge";
import {
  fetchCompanyDocument,
  getSignatorySection,
  saveSignatorySection,
  serverFieldErrors,
  uploadCompanyDocument,
} from "../../../services/companyProfileService";
import { DSC_TYPES, SIGNATORY_DESIGNATIONS, labelOf } from "../../../config/companyOptions";
import { validateEmail, validateMobile, validateSignatoryPan } from "../../../utils/companyValidators.js";
import { aadhaarFieldValue, readAadhaarInput } from "../../../../employees/aadhaarInput.js";

// 06 Signatories & DSC (spec §4/06). Cards; the whole list saves with
// "Save section". PANs and Aadhaar numbers are only ever shown masked;
// blank keeps the stored one. Each signatory has one or more DSCs, each in
// a slot of the company's DSC box. DSC secrets are write-only here: a
// blank field keeps the stored value; showing one is a separate, audited
// action (DscCard). Issuing a DSC to an employee is also done on DscCard.

const REVEAL_PERMISSION = "dsc.secret.read";
const SECRET_FIELDS = ["tokenPassword", "ekycPin", "downloadKey"];
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const newKey = () => crypto.randomUUID();

const initials = (name) =>
  String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

const toDscRow = (dsc = {}) => ({
  ...dsc,
  key: dsc._id || newKey(),
  _id: dsc._id,
  type: dsc.type || "",
  certificateNo: dsc.certificateNo || "",
  issuedOn: dsc.issuedOn || "",
  validTill: dsc.validTill || "",
  slotNo: dsc.slotNo || "",
  portals: dsc.portals || [],
  tokenPassword: "",
  ekycPin: "",
  downloadKey: "",
  custody: dsc.custody || { status: "in_box" },
  custodyLog: dsc.custodyLog || [],
});

const toRow = (signatory = {}) => ({
  key: signatory._id || newKey(),
  _id: signatory._id,
  name: signatory.name || "",
  designation: signatory.designation || "director",
  din: signatory.din || "",
  pan: "",
  panMasked: signatory.panMasked || "",
  clearPan: false,
  aadhaar: "",
  aadhaarMasked: signatory.aadhaarMasked || "",
  officialEmail: signatory.officialEmail || "",
  mobile: signatory.mobile || "",
  photoDocument: signatory.photoDocument || null,
  aadhaarDocument: signatory.aadhaarDocument || null,
  authorisationDocument: signatory.authorisationDocument || null,
  file: null,
  photoFile: null,
  aadhaarFile: null,
  dscs: (signatory._id ? signatory.dscs || [] : [{}]).map(toDscRow),
});

const docId = (document) => document?._id || document || null;

const dscPayload = (dsc) => {
  const out = {
    _id: dsc._id,
    type: dsc.type,
    certificateNo: dsc.certificateNo.trim(),
    issuedOn: dsc.issuedOn,
    validTill: dsc.validTill,
    slotNo: dsc.slotNo.trim().toUpperCase(),
    portals: dsc.portals,
  };
  for (const field of SECRET_FIELDS) if (dsc[field]) out[field] = dsc[field];
  return out;
};

const payload = (row) => ({
  _id: row._id,
  name: row.name.trim(),
  designation: row.designation,
  din: row.din.trim(),
  pan: row.pan.trim(),
  clearPan: row.clearPan,
  aadhaar: readAadhaarInput(row.aadhaar).last4,
  officialEmail: row.officialEmail.trim(),
  mobile: row.mobile.trim(),
  photoDocument: docId(row.photoDocument),
  aadhaarDocument: docId(row.aadhaarDocument),
  authorisationDocument: docId(row.authorisationDocument),
  dscs: row.dscs.map(dscPayload),
});

const validate = (rows) => {
  const errors = {};
  const slots = new Map();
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
    const aadhaar = readAadhaarInput(row.aadhaar);
    if (aadhaar.error) errors[key("aadhaar")] = aadhaar.error;
    if (row.photoFile && !IMAGE_TYPES.includes(row.photoFile.type)) errors[key("photoDocument")] = "The photograph must be a JPG, PNG or WEBP image.";

    if (!row.dscs.length) errors[key("dscs")] = "Add at least one DSC for this signatory.";
    row.dscs.forEach((dsc, dscIndex) => {
      const dscKey = (field) => key(`dscs.${dscIndex}.${field}`);
      if (!dsc.type) errors[dscKey("type")] = "Select the DSC type.";
      const slot = dsc.slotNo.trim().toUpperCase();
      if (!slot) errors[dscKey("slotNo")] = "Enter the DSC box slot no.";
      else if (!/^[A-Z0-9][A-Z0-9 /._-]{0,19}$/.test(slot)) errors[dscKey("slotNo")] = "Use up to 20 letters, digits, spaces or / . _ -";
      else if (slots.has(slot)) errors[dscKey("slotNo")] = "Another DSC is in this slot.";
      slots.set(slot, true);
      if (dsc.issuedOn && dsc.validTill && dsc.validTill <= dsc.issuedOn) errors[dscKey("validTill")] = "Valid till must be after the issue date.";
    });
  });
  return errors;
};

// The signatory's photograph (fetched with the auth header), or initials.
function Avatar({ companyId, document, name }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!document?._id) return undefined;
    let ignore = false;
    let objectUrl = "";
    fetchCompanyDocument(companyId, document)
      .then((file) => {
        if (ignore) return;
        objectUrl = URL.createObjectURL(file);
        setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      ignore = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [companyId, document]);

  if (document?._id && url) return <img src={url} alt={`Photograph of ${name}`} className="h-11 w-11 shrink-0 rounded-full object-cover" />;
  return (
    <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-indigo-50 text-sm font-semibold text-indigo-700">
      {initials(name)}
    </span>
  );
}

function Fact({ label, children, mono }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`truncate text-sm text-slate-800 ${mono ? "font-mono text-[13px]" : ""}`}>{children || "—"}</dd>
    </div>
  );
}

// The DSC whose expiry matters most (the earliest valid-till).
const firstExpiry = (dscs) =>
  dscs
    .map((dsc) => dsc.validTill)
    .filter(Boolean)
    .sort()[0] || "";

function SignatoryCard({ row, companyId, portalLabel, canReveal, secretsAvailable, locked, onEdit, onDscChanged, onError }) {
  const expiry = firstExpiry(row.dscs);
  const days = daysUntil(expiry);
  const renew = days !== null && days <= EXPIRY_WARNING_DAYS;

  return (
    <article className="card flex flex-col gap-4 p-4" aria-label={row.name}>
      <div className="flex items-start gap-3">
        <Avatar companyId={companyId} document={row.photoDocument} name={row.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{row.name}</p>
          <p className="text-xs text-slate-500">
            {labelOf(SIGNATORY_DESIGNATIONS, row.designation)} · {row.dscs.length} DSC{row.dscs.length === 1 ? "" : "s"}
          </p>
        </div>
        {expiry && <ExpiryBadge date={expiry} />}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        <Fact label="PAN" mono>
          {row.panMasked}
        </Fact>
        <Fact label="DIN / DPIN" mono>
          {row.din}
        </Fact>
        <Fact label="Aadhaar" mono>
          {row.aadhaarMasked}
        </Fact>
        <Fact label="Mobile" mono>
          {row.mobile}
        </Fact>
        <Fact label="Official email">{row.officialEmail}</Fact>
      </dl>

      <div className="space-y-3">
        {row.dscs.map((dsc) => (
          <DscCard
            key={dsc.key}
            companyId={companyId}
            dsc={dsc}
            portalLabel={portalLabel}
            canReveal={canReveal}
            secretsAvailable={secretsAvailable}
            locked={locked}
            onChanged={onDscChanged}
            onError={onError}
          />
        ))}
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
        <DocumentButton companyId={companyId} document={row.authorisationDocument} label="Authorisation" onError={onError} />
        <DocumentButton companyId={companyId} document={row.aadhaarDocument} label="Aadhaar card" onError={onError} />
        {(row.file || row.photoFile || row.aadhaarFile) && <span className="text-xs text-slate-500">New files upload on save</span>}
        <span className="flex-1" />
        <button type="button" className={`${renew ? "btn-primary" : "btn-secondary"} h-9 px-3 text-sm`} onClick={onEdit}>
          {renew ? "Renew DSC" : "Edit"}
        </button>
      </div>
    </article>
  );
}

const fileValue = (file, document) =>
  file || (document && { name: document.file?.originalName || "Uploaded file", meta: formatBytes(document.file?.size) });

function DscForm({ dsc, path, errors, portalOptions, onChange, onRemove }) {
  const err = (field) => errors[`${path}.${field}`];
  const set = (name, value) => onChange({ [name]: value });
  const out = dsc._id && dsc.custody?.status && dsc.custody.status !== "in_box";
  const keep = (flag) => (dsc[flag] ? "Saved. Leave blank to keep it." : undefined);

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-4">
      <div className="flex items-center gap-2">
        <KeyRound size={15} className="text-indigo-600" aria-hidden="true" />
        <span className="text-sm font-semibold text-slate-800">{dsc._id ? `DSC in slot ${dsc.slotNo}` : "New DSC"}</span>
        {dsc._id && <CustodyBadge custody={dsc.custody} />}
        <span className="flex-1" />
        <button
          type="button"
          disabled={out}
          title={out ? "Get the DSC back in the box before removing it." : undefined}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 disabled:opacity-50 disabled:hover:text-slate-500"
          onClick={onRemove}
        >
          <Trash2 size={13} aria-hidden="true" /> Remove DSC
        </button>
      </div>
      <FieldGrid>
        <FormField field={{ name: "type", label: "DSC type", kind: "select", required: true, options: DSC_TYPES }} value={dsc.type} error={err("type")} onChange={set} />
        <FormField
          field={{ name: "slotNo", label: "DSC box slot no.", required: true, mono: true, maxLength: 20, size: "s" }}
          value={dsc.slotNo}
          error={err("slotNo")}
          onChange={(name, value) => set(name, value.toUpperCase())}
        />
        <FormField
          field={{ name: "certificateNo", label: "Certificate no.", rule: "docNumber", mono: true, maxLength: 60 }}
          value={dsc.certificateNo}
          error={err("certificateNo")}
          onChange={set}
        />
        <FormField field={{ name: "issuedOn", label: "Issue date", kind: "date" }} value={dsc.issuedOn} error={err("issuedOn")} onChange={set} />
        <FormField field={{ name: "validTill", label: "Valid till", kind: "date" }} value={dsc.validTill} error={err("validTill")} onChange={set} />
        <FormField
          field={{ name: "portals", label: "DSC registered on", kind: "chips", options: portalOptions, fullWidth: true }}
          value={dsc.portals}
          error={err("portals")}
          onChange={set}
        />
        <FormField
          field={{ name: "tokenPassword", label: "Token password", kind: "secret", autoComplete: "new-password", maxLength: 200, hint: keep("hasTokenPassword") }}
          value={dsc.tokenPassword}
          error={err("tokenPassword")}
          onChange={set}
        />
        <FormField
          field={{ name: "ekycPin", label: "E-KYC PIN", kind: "secret", autoComplete: "new-password", maxLength: 200, hint: keep("hasEkycPin") }}
          value={dsc.ekycPin}
          error={err("ekycPin")}
          onChange={set}
        />
        <FormField
          field={{ name: "downloadKey", label: "Download key", kind: "secret", autoComplete: "new-password", maxLength: 200, hint: keep("hasDownloadKey") }}
          value={dsc.downloadKey}
          error={err("downloadKey")}
          onChange={set}
        />
      </FieldGrid>
    </div>
  );
}

function SignatoryForm({ row, index, errors, portalOptions, secretsAvailable, onChange, onRemove, onDone }) {
  const err = (field) => errors[`signatories.${index}.${field}`];
  const set = (name, value) => onChange(index, { [name]: value });
  const setDsc = (dscIndex, patch) => onChange(index, { dscs: row.dscs.map((dsc, i) => (i === dscIndex ? { ...dsc, ...patch } : dsc)) });
  const anyOut = row.dscs.some((dsc) => dsc._id && dsc.custody?.status !== "in_box");

  return (
    <article className="card col-span-full space-y-3 p-6" aria-label={row.name ? `Edit ${row.name}` : "New signatory"}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="cp-heading">{row.name || "New signatory"}</h3>
        <button
          type="button"
          disabled={anyOut}
          title={anyOut ? "A DSC of this signatory is out of the box." : undefined}
          className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-red-700 disabled:opacity-50"
          onClick={() => onRemove(index)}
        >
          <Trash2 size={15} aria-hidden="true" /> Remove
        </button>
      </div>

      <FieldGrid>
        <FormField field={{ name: "name", label: "Name", rule: "fullName", required: true, maxLength: 100 }} value={row.name} error={err("name")} onChange={set} />
        <FormField
          field={{ name: "designation", label: "Designation", kind: "select", required: true, options: SIGNATORY_DESIGNATIONS }}
          value={row.designation}
          error={err("designation")}
          onChange={set}
        />
        <FormField field={{ name: "din", label: "DIN / DPIN", mono: true, maxLength: 8, inputMode: "numeric" }} value={row.din} error={err("din")} onChange={set} />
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
          field={{
            name: "aadhaar",
            label: "Aadhaar",
            mono: true,
            maxLength: 14,
            inputMode: "numeric",
            autoComplete: "off",
            placeholder: row.aadhaarMasked || "Last 4 digits",
            hint: row.aadhaarMasked ? "Only the last 4 digits are kept. Leave blank to keep the saved one." : "Only the last 4 digits are kept.",
          }}
          value={row.aadhaar}
          error={err("aadhaar")}
          onChange={(name, value) => set(name, aadhaarFieldValue(value))}
        />
        <FormField field={{ name: "officialEmail", label: "Official email", kind: "email" }} value={row.officialEmail} error={err("officialEmail")} onChange={set} />
        <FormField field={{ name: "mobile", label: "Mobile", kind: "tel", inputMode: "tel" }} value={row.mobile} error={err("mobile")} onChange={set} />
        <FormField
          field={{ name: "photoDocument", label: "Photograph", kind: "file" }}
          value={fileValue(row.photoFile, row.photoDocument)}
          error={err("photoDocument")}
          fileProps={{ compact: true, accept: "image/jpeg,image/png,image/webp", mimeTypes: IMAGE_TYPES, limitsText: "JPG, PNG or WEBP" }}
          onChange={(name, file) => set("photoFile", file)}
        />
        <FormField
          field={{ name: "aadhaarDocument", label: "Aadhaar card", kind: "file" }}
          value={fileValue(row.aadhaarFile, row.aadhaarDocument)}
          error={err("aadhaarDocument")}
          fileProps={{ compact: true }}
          onChange={(name, file) => set("aadhaarFile", file)}
        />
        <FormField
          field={{ name: "authorisationDocument", label: "Authorisation document (board resolution or letter)", kind: "file", fullWidth: true }}
          value={fileValue(row.file, row.authorisationDocument)}
          error={err("authorisationDocument")}
          fileProps={{ compact: true }}
          onChange={(name, file) => set("file", file)}
        />
      </FieldGrid>

      <h4 className="flex items-center gap-2 border-t border-slate-100 pt-4 cp-heading">
        <KeyRound size={16} className="text-indigo-600" aria-hidden="true" />
        Digital signature certificates
      </h4>
      {!secretsAvailable && (
        <p className="text-xs text-amber-700">DSC_SECRET_KEY isn't set on the server: leave the token password, e-KYC PIN and download key blank.</p>
      )}
      {err("dscs") && (
        <p role="alert" className="text-sm text-red-700">
          {err("dscs")}
        </p>
      )}
      <div className="space-y-3">
        {row.dscs.map((dsc, dscIndex) => (
          <DscForm
            key={dsc.key}
            dsc={dsc}
            path={`signatories.${index}.dscs.${dscIndex}`}
            errors={errors}
            portalOptions={portalOptions}
            onChange={(patch) => setDsc(dscIndex, patch)}
            onRemove={() => onChange(index, { dscs: row.dscs.filter((_, i) => i !== dscIndex) })}
          />
        ))}
      </div>
      <button type="button" className="btn-secondary h-9 px-3 text-sm" onClick={() => onChange(index, { dscs: [...row.dscs, toDscRow()] })}>
        <Plus size={15} aria-hidden="true" /> Add DSC
      </button>

      <div className="flex justify-end border-t border-slate-100 pt-4">
        <button type="button" className="btn-secondary h-10" onClick={onDone}>
          Done
        </button>
      </div>
    </article>
  );
}

// The company's own "registered on" portal names, next to the built-in ones.
function PortalOptions({ options, custom, errors, onChange }) {
  const [name, setName] = useState("");
  const builtIn = options.filter((option) => option.builtIn);

  const add = () => {
    const label = name.trim().replace(/\s+/g, " ");
    if (!label) return;
    onChange([...custom, { label }]);
    setName("");
  };

  return (
    <section className="card space-y-3 p-4" aria-labelledby="dsc-portals-heading">
      <h3 id="dsc-portals-heading" className="cp-heading">
        DSC portals
      </h3>
      <p className="text-xs text-slate-500">Where a DSC can be registered. Add your own next to the built-in ones.</p>
      <ul className="flex flex-wrap gap-2">
        {builtIn.map((option) => (
          <li key={option.key} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
            {option.label}
          </li>
        ))}
        {custom.map((option, index) => (
          <li key={option.key || `new-${index}`} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 py-0.5 pl-2 pr-1 text-xs text-indigo-800">
            <input
              aria-label="Portal name"
              className="h-6 w-32 border-0 bg-transparent px-1 py-0 text-xs focus:ring-1"
              value={option.label}
              maxLength={40}
              onChange={(event) => onChange(custom.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)))}
            />
            <button type="button" aria-label={`Remove ${option.label}`} className="rounded-full p-0.5 hover:bg-indigo-100" onClick={() => onChange(custom.filter((_, i) => i !== index))}>
              <X size={12} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="New portal name"
          className="h-9 w-56 text-sm"
          placeholder="e.g. ICEGATE"
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className="btn-secondary h-9 px-3 text-sm" onClick={add} disabled={!name.trim()}>
          <Plus size={15} aria-hidden="true" /> Add portal
        </button>
      </div>
      {Object.entries(errors)
        .filter(([key]) => key.startsWith("dscPortalOptions"))
        .map(([key, message]) => (
          <p key={key} role="alert" className="text-xs text-red-700">
            {message}
          </p>
        ))}
    </section>
  );
}

const customPortals = (options = []) => options.filter((option) => !option.builtIn).map(({ key, label }) => ({ key, label }));

export default function SignatorySection({ company, setDirty, registerActions }) {
  const { user } = useAuth();
  const canReveal = useMemo(() => (user?.permissions || []).includes(REVEAL_PERMISSION), [user]);

  const [baseline, setBaseline] = useState(null);
  const [rows, setRows] = useState([]);
  const [portalBase, setPortalBase] = useState([]);
  const [portals, setPortals] = useState([]);
  const [builtInPortals, setBuiltInPortals] = useState([]);
  const [secretsAvailable, setSecretsAvailable] = useState(true);
  const [editing, setEditing] = useState(() => new Set());
  const [errors, setErrors] = useState({});
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState(null);

  const applyServer = (data) => {
    const next = data.signatories.map(toRow);
    setBaseline(next);
    setRows(next);
    const custom = customPortals(data.dscPortalOptions);
    setPortalBase(custom);
    setPortals(custom);
    setBuiltInPortals((data.dscPortalOptions || []).filter((option) => option.builtIn));
    setSecretsAvailable(data.dscSecretsAvailable !== false);
  };

  useEffect(() => {
    let ignore = false;
    getSignatorySection(company._id)
      .then((data) => !ignore && applyServer(data))
      .catch((error) => !ignore && setLoadError(errMsg(error)));
    return () => {
      ignore = true;
    };
  }, [company._id]);

  const portalOptions = useMemo(
    () => [
      ...builtInPortals.map((option) => ({ value: option.key, label: option.label })),
      ...portals.filter((option) => option.key).map((option) => ({ value: option.key, label: option.label })),
    ],
    [builtInPortals, portals]
  );
  const portalLabel = (key) => portalOptions.find((option) => option.value === key)?.label || key;

  const dirty =
    Boolean(baseline) &&
    (JSON.stringify(rows.map(payload)) !== JSON.stringify(baseline.map(payload)) ||
      JSON.stringify(portals) !== JSON.stringify(portalBase) ||
      rows.some((row) => row.file || row.photoFile || row.aadhaarFile));

  const update = (index, patch) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(next)) {
        if (Object.keys(patch).some((field) => key.startsWith(`signatories.${index}.${field}`))) delete next[key];
      }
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

  // A custody change or a cleared download key: update the DSC in place
  // (baseline too, so it doesn't count as an unsaved change).
  const replaceDsc = (dsc, message) => {
    const patchRows = (list) =>
      list.map((row) => ({ ...row, dscs: row.dscs.map((item) => (item._id && item._id === dsc._id ? { ...toDscRow(dsc), key: item.key } : item)) }));
    setBaseline((current) => patchRows(current || []));
    setRows(patchRows);
    if (message) setNotice({ type: "success", text: message });
  };

  const save = async () => {
    const validation = validate(rows);
    if (Object.keys(validation).length) {
      setErrors(validation);
      setEditing(new Set(rows.filter((row, index) => Object.keys(validation).some((key) => key.startsWith(`signatories.${index}.`))).map((row) => row.key)));
      throw new Error("Please fix the highlighted fields.");
    }

    try {
      // Upload new files first; the save stores their ids.
      const uploads = [
        ["file", "authorisationDocument", "board_resolution"],
        ["photoFile", "photoDocument", "signatory_photo"],
        ["aadhaarFile", "aadhaarDocument", "signatory_aadhaar"],
      ];
      const uploaded = [];
      for (const row of rows) {
        let next = row;
        for (const [fileKey, docKey, category] of uploads) {
          if (!next[fileKey]) continue;
          const document = await uploadCompanyDocument(company._id, next[fileKey], { category });
          next = { ...next, [fileKey]: null, [docKey]: document };
        }
        uploaded.push(next);
      }
      setRows(uploaded);

      const result = await saveSignatorySection(company._id, {
        signatories: uploaded.map(payload),
        dscPortalOptions: portals.map(({ key, label }) => ({ ...(key ? { key } : {}), label: label.trim() })),
      });
      applyServer(result);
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
    setPortals(portalBase);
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

  const sectionErrors = ["signatories", "dscs"].map((key) => errors[key]).filter(Boolean);

  return (
    <div className="space-y-6">
      <Alert msg={notice} />
      {sectionErrors.map((message) => (
        <Alert key={message} msg={{ type: "error", text: message }} />
      ))}

      <PortalOptions options={builtInPortals} custom={portals} errors={errors} onChange={setPortals} />

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(360px,1fr))]">
        {rows.map((row, index) =>
          editing.has(row.key) ? (
            <SignatoryForm
              key={row.key}
              row={row}
              index={index}
              errors={errors}
              portalOptions={portalOptions}
              secretsAvailable={secretsAvailable}
              onChange={update}
              onRemove={remove}
              onDone={() => toggleEdit(row.key, false)}
            />
          ) : (
            <SignatoryCard
              key={row.key}
              row={row}
              companyId={company._id}
              portalLabel={portalLabel}
              canReveal={canReveal}
              secretsAvailable={secretsAvailable}
              locked={dirty}
              onEdit={() => toggleEdit(row.key, true)}
              onDscChanged={replaceDsc}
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
        Private keys stay on the signatory's USB token and are never stored here. Token passwords, e-KYC PINs and download keys
        are encrypted and never listed; showing one asks for your password and is recorded in the audit log. Changes are kept
        when you click Done; use Save section to store them.
      </p>
    </div>
  );
}
