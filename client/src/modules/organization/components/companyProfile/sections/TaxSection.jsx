import { useEffect, useMemo, useState } from "react";
import { RULES } from "../../../../../shared/fieldRules.js";
import { Plus, ScanText, Trash2 } from "lucide-react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import ChipFilter from "../../../../../components/form/ChipFilter";
import DataTable from "../../../../../components/form/DataTable";
import InfoBanner from "../../../../../components/form/InfoBanner";
import Alert from "../../../../../components/shared/Alert";
import CertificateCell from "./CertificateCell";
import OcrPanel from "./OcrPanel";
import useSectionBridge from "../../../hooks/useSectionBridge";
import useProofOcr from "../../../hooks/useProofOcr";
import {
  GST_TYPES,
  REGISTRATION_FILTERS,
  REGISTRATION_STATUSES,
  REGISTRATION_TYPES,
  registrationLabel,
} from "../../../config/companyOptions";
import {
  REGISTRATION_FORMATS,
  registrationFormatOf,
  validateGstin,
  validateLin,
  validatePan,
  validateStatutoryRegistration,
  validateTan,
  validateUdyam,
} from "../../../utils/companyValidators.js";
import { extractCompanyFields } from "../../../utils/companyOcrExtract.js";
import {
  FILLED_RING,
  clearPendingProofValues,
  getPendingProofValues,
} from "../../../utils/pendingProofValues.js";
import {
  getTaxSection,
  saveTaxSection,
  serverFieldErrors,
  uploadCompanyDocument,
} from "../../../services/companyProfileService";
import { listLocations } from "../../../services/locationService";
import { errMsg } from "../../../../../api";

const EXPIRY_WARNING_DAYS = 30;
const newKey = () => crypto.randomUUID();
const typeInfo = (type) => REGISTRATION_TYPES.find((item) => item.value === type);

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date()
  );

const daysUntil = (date) => {
  const toUtc = (value) => {
    const [y, m, d] = value.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(date) - toUtc(todayIst())) / 86400000);
};

const toTanRow = (tan = {}) => ({
  key: tan._id || newKey(),
  _id: tan._id,
  tan: tan.tan || "",
  deductionPoint: tan.deductionPoint || "",
  location: tan.location?._id || tan.location || "",
  status: tan.status || "active",
  document: tan.document || null,
  file: null,
});

const toRegistrationRow = (registration = {}) => ({
  key: registration._id || newKey(),
  _id: registration._id,
  type: registration.type || "",
  number: registration.number || "",
  state: registration.state || "",
  location: registration.location?._id || registration.location || "",
  gstType: registration.gstType || (registration.type === "gstin" ? "regular" : ""),
  validFrom: registration.validFrom || "",
  validTill: registration.validTill || "",
  status: registration.status || "active",
  document: registration.document || null,
  file: null,
});

const fromData = (company, data) => ({
  values: { pan: company.pan || "", lin: company.lin || "", udyam: company.udyam || "" },
  tans: (data.tans || []).map(toTanRow),
  registrations: (data.registrations || []).map(toRegistrationRow),
});

// Server payloads (also used to detect unsaved changes).
const tanPayload = (row) => ({
  _id: row._id,
  tan: row.tan,
  deductionPoint: row.deductionPoint,
  location: row.location || null,
  status: row.status,
  document: row.document?._id || null,
});

const registrationPayload = (row) => ({
  _id: row._id,
  type: row.type,
  number: row.number,
  state: row.state,
  location: row.location || null,
  gstType: row.type === "gstin" ? row.gstType || "regular" : undefined,
  validFrom: row.validFrom,
  validTill: row.validTill,
  status: row.status,
  document: row.document?._id || null,
});

const validate = (entityType, values, tans, registrations) => {
  const errors = {};

  const pan = validatePan(values.pan, entityType);
  if (!pan.ok) errors.pan = pan.error;
  const lin = validateLin(values.lin);
  if (!lin.ok) errors.lin = lin.error;
  const udyam = validateUdyam(values.udyam);
  if (!udyam.ok) errors.udyam = udyam.error;

  const seenTans = new Set();
  tans.forEach((row, index) => {
    const result = validateTan(row.tan);
    if (!row.tan.trim()) errors[`tans.${index}.tan`] = "Enter the TAN.";
    else if (!result.ok) errors[`tans.${index}.tan`] = result.error;
    else if (seenTans.has(result.value)) errors[`tans.${index}.tan`] = "This TAN is already listed.";
    seenTans.add(result.value);
  });

  const seenRegistrations = new Set();
  registrations.forEach((row, index) => {
    const path = (field) => `registrations.${index}.${field}`;
    if (!row.type) errors[path("type")] = "Select the type.";
    const number = row.number.trim();

    if (!number) errors[path("number")] = "Enter the number.";
    else {
      const result = validateStatutoryRegistration(row.type, number, { state: row.state, pan: pan.ok ? pan.value : "" });
      if (!result.ok) errors[path("number")] = result.error;
    }

    const key = `${row.type}:${number.toUpperCase()}`;
    if (number && seenRegistrations.has(key)) errors[path("number")] = "This registration is already listed.";
    seenRegistrations.add(key);

    if (row.validFrom && row.validTill && row.validTill < row.validFrom) {
      errors[path("validTill")] = "Must be on or after valid from.";
    }
  });

  return errors;
};

// Compact controls used inside the tables.
const cellInput = "field-control min-w-[140px]";
const ErrorText = ({ children }) =>
  children ? (
    <p role="alert" className="mt-1 max-w-[260px] text-xs text-red-700">
      {children}
    </p>
  ) : null;

export default function TaxSection({ company, setDirty, registerActions }) {
  const [baseline, setBaseline] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [values, setValues] = useState(null);
  const [tans, setTans] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [locations, setLocations] = useState([]);
  const [filter, setFilter] = useState("all");
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState("");
  // Keys pre-filled from Basic info's proof review (`pan`, `tan:<row key>`).
  const [filled, setFilled] = useState([]);
  const proofOcr = useProofOcr(company);
  const ring = (key) => (filled.includes(key) ? FILLED_RING : "");

  useEffect(() => {
    let ignore = false;

    getTaxSection(company._id)
      .then((data) => {
        if (ignore) return;
        const next = fromData(company, data);
        setBaseline(next);
        setRegistrations(next.registrations);

        // Pre-fill from values applied in Basic info's registration-proof review.
        const pending = getPendingProofValues(company._id, "tax");
        const marks = [];
        let values = next.values;
        let tanRows = next.tans;
        if (pending?.pan && pending.pan !== values.pan) {
          values = { ...values, pan: pending.pan };
          marks.push("pan");
        }
        if (pending?.tan && !tanRows.some((row) => row.tan.toUpperCase() === pending.tan)) {
          const row = toTanRow({ tan: pending.tan });
          tanRows = [...tanRows, row];
          marks.push(`tan:${row.key}`);
        }
        setValues(values);
        setTans(tanRows);
        setFilled(marks);
      })
      .catch((error) => {
        if (!ignore) setLoadError(errMsg(error));
      });

    listLocations({ company: company._id, status: "all" })
      .then((items) => {
        if (!ignore) setLocations(items);
      })
      .catch(() => {});

    return () => {
      ignore = true;
    };
    // Load once per mount; the shell remounts the section per company.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company._id]);

  const dirty =
    Boolean(baseline) &&
    (JSON.stringify(values) !== JSON.stringify(baseline.values) ||
      JSON.stringify(tans.map(tanPayload)) !== JSON.stringify(baseline.tans.map(tanPayload)) ||
      JSON.stringify(registrations.map(registrationPayload)) !==
        JSON.stringify(baseline.registrations.map(registrationPayload)) ||
      tans.some((row) => row.file) ||
      registrations.some((row) => row.file));

  const locationOptions = useMemo(
    () => [{ value: "", label: "—" }, ...locations.map((item) => ({ value: item._id, label: item.name }))],
    [locations]
  );

  const counts = useMemo(() => {
    const result = { all: registrations.length };
    for (const row of registrations) {
      const group = typeInfo(row.type)?.group;
      if (group) result[group] = (result[group] || 0) + 1;
    }
    return result;
  }, [registrations]);

  // -- Editing helpers ---------------------------------------------------
  const clearErrors = (...keys) =>
    setErrors((current) => {
      const next = { ...current };
      for (const key of keys) delete next[key];
      return next;
    });

  const setField = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    clearErrors(name);
    setFilled((current) => current.filter((key) => key !== name));
  };

  const updateTan = (index, patch) => {
    setTans((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    clearErrors(...Object.keys(patch).map((field) => `tans.${index}.${field}`));
  };

  const updateRegistration = (index, patch) => {
    setRegistrations((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    clearErrors(...Object.keys(patch).map((field) => `registrations.${index}.${field}`));
  };

  // Error keys are by position; drop them when rows are removed.
  const dropRowErrors = (prefix) =>
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(prefix))));

  const addRegistration = () => {
    const group = filter === "all" ? null : filter;
    const type = group ? REGISTRATION_TYPES.find((item) => item.group === group)?.value || "" : "";
    setRegistrations((rows) => [...rows, toRegistrationRow({ type })]);
  };

  // -- OCR ---------------------------------------------------------------
  const readProof = () =>
    proofOcr.read((text) => {
      const found = extractCompanyFields(text);
      const rows = [];
      if (found.pan) {
        const check = validatePan(found.pan, company.entityType);
        rows.push({ field: "pan", label: "PAN", extracted: found.pan, current: values.pan, error: check.ok ? null : check.error, repaired: found.repaired.pan });
      }
      if (found.tan) {
        const check = validateTan(found.tan);
        const listed = tans.some((row) => row.tan.toUpperCase() === found.tan);
        rows.push({
          field: "tan",
          label: "TAN (adds a row)",
          extracted: found.tan,
          current: listed ? found.tan : "",
          repaired: found.repaired.tan,
          error: check.ok ? null : check.error,
        });
      }
      return rows;
    });

  const applyOcr = (picked) => {
    if (picked.pan) setField("pan", picked.pan);
    if (picked.tan && !tans.some((row) => row.tan.toUpperCase() === picked.tan)) {
      setTans((rows) => [...rows, toTanRow({ tan: picked.tan })]);
    }
    proofOcr.discard();
  };

  // -- Save / cancel -------------------------------------------------------
  const save = async () => {
    const normalised = {
      pan: values.pan.trim().toUpperCase(),
      lin: values.lin.trim().toUpperCase(),
      udyam: values.udyam.trim().toUpperCase(),
    };
    const found = validate(company.entityType, normalised, tans, registrations);
    if (Object.keys(found).length) {
      setErrors(found);
      if (Object.keys(found).some((key) => key.startsWith("registrations."))) setFilter("all");
      throw new Error("Please fix the highlighted fields.");
    }

    try {
      // Upload new certificates first; keep the ids on the rows so a retry
      // doesn't upload them twice.
      const uploadedTans = [];
      for (const row of tans) {
        if (!row.file) {
          uploadedTans.push(row);
          continue;
        }
        const document = await uploadCompanyDocument(company._id, row.file, { category: "tan_certificate", number: row.tan });
        uploadedTans.push({ ...row, document, file: null });
      }
      setTans(uploadedTans);

      const uploadedRegistrations = [];
      for (const row of registrations) {
        if (!row.file) {
          uploadedRegistrations.push(row);
          continue;
        }
        const document = await uploadCompanyDocument(company._id, row.file, {
          category: typeInfo(row.type)?.documentCategory || "other",
          number: row.number,
        });
        uploadedRegistrations.push({ ...row, document, file: null });
      }
      setRegistrations(uploadedRegistrations);

      const result = await saveTaxSection(company._id, {
        ...normalised,
        tans: uploadedTans.map(tanPayload),
        registrations: uploadedRegistrations.map(registrationPayload),
      });

      const next = fromData(result.company, result);
      setBaseline(next);
      setValues(next.values);
      setTans(next.tans);
      setRegistrations(next.registrations);
      setErrors({});
      setFilled([]);
      clearPendingProofValues(company._id, "tax");
      return result.company;
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) {
        setErrors(fields);
        setFilter("all");
      }
      throw error;
    }
  };

  const cancel = () => {
    if (!baseline) return;
    setValues(baseline.values);
    setTans(baseline.tans);
    setRegistrations(baseline.registrations);
    setErrors({});
    setNotice("");
    setFilled([]);
    clearPendingProofValues(company._id, "tax");
    proofOcr.discard();
  };

  useSectionBridge({ dirty, save, cancel, setDirty, registerActions });

  if (loadError) return <Alert msg={{ type: "error", text: loadError }} />;
  if (!values) {
    return (
      <div role="status" className="card p-6 text-sm text-slate-500">
        Loading tax details…
      </div>
    );
  }

  // -- Tables ------------------------------------------------------------
  const tanColumns = [
    {
      key: "tan",
      header: "TAN",
      render: ({ row, index }) => (
        <div>
          <input
            className={`${cellInput} font-mono uppercase ${filled.includes(`tan:${row.key}`) ? "ring-2 ring-indigo-300" : ""}`}
            aria-label={`TAN, row ${index + 1}`}
            aria-invalid={Boolean(errors[`tans.${index}.tan`]) || undefined}
            value={row.tan}
            maxLength={10}
            onChange={(event) => updateTan(index, { tan: event.target.value.toUpperCase() })}
          />
          <ErrorText>{errors[`tans.${index}.tan`]}</ErrorText>
        </div>
      ),
    },
    {
      key: "deductionPoint",
      header: "Deduction point / location",
      render: ({ row, index }) => (
        <div className="flex min-w-[220px] flex-col gap-2">
          <input
            className={cellInput}
            aria-label={`Deduction point, row ${index + 1}`}
            placeholder="e.g. Mumbai HO payroll"
            value={row.deductionPoint}
            maxLength={120}
            onChange={(event) => updateTan(index, { deductionPoint: RULES.address.clean(event.target.value) })}
          />
          <select
            className={cellInput}
            aria-label={`Location, row ${index + 1}`}
            value={row.location}
            onChange={(event) => updateTan(index, { location: event.target.value })}
          >
            {locationOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.value ? option.label : "No location"}
              </option>
            ))}
          </select>
          <ErrorText>{errors[`tans.${index}.location`]}</ErrorText>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: ({ row, index }) => (
        <select
          className={cellInput}
          aria-label={`TAN status, row ${index + 1}`}
          value={row.status}
          onChange={(event) => updateTan(index, { status: event.target.value })}
        >
          {REGISTRATION_STATUSES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ),
    },
    {
      key: "certificate",
      header: "Certificate",
      render: ({ row, index }) => (
        <div>
          <CertificateCell
            companyId={company._id}
            row={row}
            label={`TAN row ${index + 1}`}
            onPick={(file) => updateTan(index, { file })}
            onClear={() => updateTan(index, { file: null })}
            onError={setNotice}
          />
          <ErrorText>{errors[`tans.${index}.document`]}</ErrorText>
        </div>
      ),
    },
    {
      key: "remove",
      header: <span className="sr-only">Remove</span>,
      align: "right",
      render: ({ index }) => (
        <button
          type="button"
          className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
          aria-label={`Remove TAN row ${index + 1}`}
          onClick={() => {
            setTans((rows) => rows.filter((_, i) => i !== index));
            dropRowErrors("tans.");
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      ),
    },
  ];

  const registrationColumns = [
    {
      key: "type",
      header: "Registration type",
      render: ({ row, index }) => (
        <div>
          <select
            className={`${cellInput} min-w-[190px]`}
            aria-label={`Registration type, row ${index + 1}`}
            value={row.type}
            onChange={(event) =>
              updateRegistration(index, {
                type: event.target.value,
                gstType: event.target.value === "gstin" ? row.gstType || "regular" : "",
              })
            }
          >
            <option value="" disabled>
              Select…
            </option>
            {REGISTRATION_TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ErrorText>{errors[`registrations.${index}.type`]}</ErrorText>
        </div>
      ),
    },
    {
      key: "number",
      header: "Number",
      render: ({ row, index }) => {
        // Expected format for the type (and state, for PT); checked as you type.
        const format = registrationFormatOf(row.type, { state: row.state });
        const live = row.number.trim()
          ? validateStatutoryRegistration(row.type, row.number, { state: row.state })
          : { ok: true };
        const saved = errors[`registrations.${index}.number`];
        const hintId = `registration-${row.key}-format`;
        return (
        <div className="flex min-w-[200px] flex-col gap-2">
          <input
            className={`${cellInput} font-mono uppercase`}
            aria-label={`Registration number, row ${index + 1}`}
            aria-invalid={Boolean(saved || !live.ok) || undefined}
            aria-describedby={hintId}
            placeholder={format.placeholder || undefined}
            value={row.number}
            maxLength={60}
            onChange={(event) => updateRegistration(index, { number: event.target.value.toUpperCase() })}
          />
          {!saved && (
            <p id={hintId} className={`max-w-[260px] text-xs ${live.ok ? "text-slate-500" : "text-red-700"}`}>
              {live.ok ? format.hint : live.error}
            </p>
          )}
          {row.type === "gstin" && (
            <select
              className={cellInput}
              aria-label={`GST type, row ${index + 1}`}
              value={row.gstType || "regular"}
              onChange={(event) => updateRegistration(index, { gstType: event.target.value })}
            >
              {GST_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
          <ErrorText>{saved || errors[`registrations.${index}.gstType`]}</ErrorText>
        </div>
        );
      },
    },
    {
      key: "state",
      header: "State",
      render: ({ row, index }) => {
        if (row.type === "gstin") {
          const derived = validateGstin(row.number).stateName;
          return (
            <span className="text-sm text-slate-600" title="Derived from the first two digits of the GSTIN">
              {derived || row.state || "—"}
            </span>
          );
        }
        return (
          <input
            className={cellInput}
            aria-label={`State, row ${index + 1}`}
            value={row.state}
            maxLength={100}
            onChange={(event) => updateRegistration(index, { state: RULES.place.clean(event.target.value) })}
          />
        );
      },
    },
    {
      key: "location",
      header: "Location",
      render: ({ row, index }) => (
        <div>
          <select
            className={cellInput}
            aria-label={`Location, registration row ${index + 1}`}
            value={row.location}
            onChange={(event) => updateRegistration(index, { location: event.target.value })}
          >
            {locationOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ErrorText>{errors[`registrations.${index}.location`]}</ErrorText>
        </div>
      ),
    },
    {
      key: "validFrom",
      header: "Valid from",
      render: ({ row, index }) => (
        <div>
          <input
            type="date"
            className={cellInput}
            aria-label={`Valid from, row ${index + 1}`}
            value={row.validFrom}
            onChange={(event) => updateRegistration(index, { validFrom: event.target.value })}
          />
          <ErrorText>{errors[`registrations.${index}.validFrom`]}</ErrorText>
        </div>
      ),
    },
    {
      key: "validTill",
      header: "Valid till",
      render: ({ row, index }) => {
        const days = row.validTill && row.status === "active" ? daysUntil(row.validTill) : null;
        return (
          <div>
            <input
              type="date"
              className={cellInput}
              aria-label={`Valid till, row ${index + 1}`}
              value={row.validTill}
              onChange={(event) => updateRegistration(index, { validTill: event.target.value })}
            />
            {days !== null && days < 0 && <p className="mt-1 text-xs font-medium text-red-700">Expired</p>}
            {days !== null && days >= 0 && days <= EXPIRY_WARNING_DAYS && (
              <p className="mt-1 text-xs font-medium text-tone-warn-fg">
                Expires in {days} day{days === 1 ? "" : "s"}
              </p>
            )}
            <ErrorText>{errors[`registrations.${index}.validTill`]}</ErrorText>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: ({ row, index }) => (
        <select
          className={cellInput}
          aria-label={`Registration status, row ${index + 1}`}
          value={row.status}
          onChange={(event) => updateRegistration(index, { status: event.target.value })}
        >
          {REGISTRATION_STATUSES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ),
    },
    {
      key: "certificate",
      header: "Certificate",
      render: ({ row, index }) => (
        <div>
          <CertificateCell
            companyId={company._id}
            row={row}
            label={`registration row ${index + 1}`}
            onPick={(file) => updateRegistration(index, { file })}
            onClear={() => updateRegistration(index, { file: null })}
            onError={setNotice}
          />
          <ErrorText>{errors[`registrations.${index}.document`]}</ErrorText>
        </div>
      ),
    },
    {
      key: "remove",
      header: <span className="sr-only">Remove</span>,
      align: "right",
      render: ({ index }) => (
        <button
          type="button"
          className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
          aria-label={`Remove registration row ${index + 1}`}
          onClick={() => {
            setRegistrations((rows) => rows.filter((_, i) => i !== index));
            dropRowErrors("registrations.");
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      ),
    },
  ];

  // Keep each row's index in the full list (error keys use it).
  const tanRows = tans.map((row, index) => ({ row, index, _id: row.key }));
  const registrationRows = registrations
    .map((row, index) => ({ row, index, _id: row.key }))
    .filter(({ row }) => filter === "all" || typeInfo(row.type)?.group === filter || !row.type);

  const hiddenErrors =
    filter !== "all" &&
    registrations.some(
      (row, index) =>
        typeInfo(row.type)?.group !== filter && Object.keys(errors).some((key) => key.startsWith(`registrations.${index}.`))
    );

  return (
    <div className="space-y-6">
      {notice && <Alert msg={{ type: "error", text: notice }} />}

      {filled.length > 0 && (
        <InfoBanner>
          The highlighted values were filled from the registration proof in <strong>Basic info</strong>. Check them, then
          save this section to keep them, or cancel to drop them.
        </InfoBanner>
      )}

      <section aria-labelledby="tax-company" className="card space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="tax-company" className="cp-heading">
            Company-level identifiers
          </h3>
          {proofOcr.available && (
            <button
              type="button"
              className="btn-secondary h-10"
              onClick={readProof}
              disabled={proofOcr.ocr.status === "reading"}
            >
              <ScanText size={16} aria-hidden="true" />
              Read from registration proof
            </button>
          )}
        </div>

        {proofOcr.error && <Alert msg={{ type: "error", text: proofOcr.error }} />}
        <OcrPanel ocr={proofOcr.ocr} rows={proofOcr.rows} onApply={applyOcr} onDiscard={proofOcr.discard} onRetry={readProof} />

        <FieldGrid>
          <FormField
            className={`rounded-lg ${ring("pan")}`}
            field={{ name: "pan", label: "PAN", required: true, ocr: true, mono: true, maxLength: 10, autoComplete: "off" }}
            value={values.pan}
            error={errors.pan}
            onChange={(name, value) => setField(name, value.toUpperCase())}
          />
          <FormField
            field={{
              name: "cin",
              label: registrationLabel(company.entityType, company.registrationProofOption),
              readOnly: true,
              mono: true,
              hint: "Edit it in Basic info.",
            }}
            value={company.registrationNumber || ""}
            onChange={() => {}}
          />
          <FormField
            field={{
              name: "lin",
              label: "LIN (Shram Suvidha)",
              mono: true,
              maxLength: 10,
              inputMode: "numeric",
              placeholder: REGISTRATION_FORMATS.lin.placeholder,
              hint: REGISTRATION_FORMATS.lin.hint,
            }}
            value={values.lin}
            error={errors.lin || (values.lin && !validateLin(values.lin).ok ? validateLin(values.lin).error : undefined)}
            onChange={(name, value) => setField(name, value.toUpperCase())}
          />
          <FormField
            field={{ name: "udyam", label: "Udyam registration", mono: true, maxLength: 19, placeholder: "UDYAM-MH-12-1234567" }}
            value={values.udyam}
            error={errors.udyam}
            onChange={(name, value) => setField(name, value.toUpperCase())}
          />
        </FieldGrid>
      </section>

      <section aria-labelledby="tax-tan" className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-[18px] pt-4 pb-3">
          <div>
            <h3 id="tax-tan" className="cp-heading">
              TAN
            </h3>
            <p className="text-sm text-slate-500">One TAN per tax deduction point.</p>
          </div>
          <button
            type="button"
            className="btn-secondary h-10"
            onClick={() => setTans((rows) => [...rows, toTanRow()])}
            disabled={tans.length >= 50}
          >
            <Plus size={16} aria-hidden="true" />
            Add TAN
          </button>
        </div>
        <DataTable
          caption="TANs"
          columns={tanColumns}
          rows={tanRows}
          emptyMessage="No TANs yet."
        />
      </section>

      <section aria-labelledby="tax-registrations" className="card overflow-hidden">
        <div className="space-y-3 px-[18px] pt-4 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="tax-registrations" className="cp-heading">
                Statutory registrations
              </h3>
              <p className="text-sm text-slate-500">GST, PF, ESIC, PT, Shops &amp; Establishment, LWF and licences.</p>
            </div>
            <button type="button" className="btn-secondary h-10" onClick={addRegistration} disabled={registrations.length >= 200}>
              <Plus size={16} aria-hidden="true" />
              Add registration
            </button>
          </div>

          <ChipFilter
            label="Filter registrations"
            value={filter}
            onChange={setFilter}
            options={REGISTRATION_FILTERS.map((option) => ({ ...option, count: counts[option.value] || 0 }))}
          />

          {hiddenErrors && (
            <InfoBanner variant="warning">Some rows hidden by this filter have errors. Choose “All” to see them.</InfoBanner>
          )}
        </div>
        <DataTable
          caption="Statutory registrations"
          columns={registrationColumns}
          rows={registrationRows}
          emptyMessage={filter === "all" ? "No registrations yet." : "No registrations of this type."}
        />
      </section>
    </div>
  );
}
