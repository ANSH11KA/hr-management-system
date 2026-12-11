import { useEffect, useState } from "react";
import { Plus, ScanText, Trash2 } from "lucide-react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import AddressFields from "../../../../../components/form/AddressFields";
import { localityRequired } from "../../../../../components/form/addressLookup";
import InfoBanner from "../../../../../components/form/InfoBanner";
import Alert from "../../../../../components/shared/Alert";
import OcrPanel from "./OcrPanel";
import useSectionBridge from "../../../hooks/useSectionBridge";
import useProofOcr from "../../../hooks/useProofOcr";
import { ADDRESS_TYPES, labelOf } from "../../../config/companyOptions";
import { validatePin } from "../../../utils/companyValidators.js";
import { extractCompanyFields, splitAddress } from "../../../utils/companyOcrExtract.js";
import { isoToText } from "../../../../../components/form/dateText.js";
import { checkAs, isRealDate } from "../../../../../shared/fieldRules.js";
import {
  FILLED_RING,
  clearPendingProofValues,
  getPendingProofValues,
} from "../../../utils/pendingProofValues.js";
import { gstinForState, gstinOptions } from "../../../utils/bankRules.js";
import {
  getLegalSection,
  getTaxSection,
  saveLegalSection,
  serverFieldErrors,
} from "../../../services/companyProfileService";
import { errMsg } from "../../../../../api";

const COPY_FIELDS = ["line1", "line2", "country", "state", "district", "locality", "city", "pin"];

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date()
  );

const newKey = () => crypto.randomUUID();

const toRow = (address) => ({
  key: address._id || newKey(),
  _id: address._id,
  type: address.type || "",
  line1: address.line1 || "",
  line2: address.line2 || "",
  country: address.country || "India",
  state: address.state || "",
  district: address.district || "",
  locality: address.locality || "",
  city: address.city || "",
  pin: address.pin || "",
  sameAsRegistered: Boolean(address.sameAsRegistered),
  gstRegistration: address.gstRegistration?._id || address.gstRegistration || "",
  // Chosen by hand: a later state change doesn't replace it.
  gstManual: Boolean(address.gstRegistration),
  migratedFromEmbedded: Boolean(address.migratedFromEmbedded),
});

const fromData = (company, addresses) => ({
  values: {
    legalName: company.legalName || "",
    tradeName: company.tradeName || "",
    incorporationDate: company.incorporationDate || "",
  },
  addresses: addresses.map(toRow),
});

// What is compared for "unsaved changes" and sent to the server.
const payloadRow = (row) => ({
  _id: row._id,
  type: row.type,
  line1: row.line1,
  line2: row.line2,
  country: row.country,
  state: row.state,
  district: row.district,
  locality: row.locality,
  city: row.city,
  pin: row.pin,
  sameAsRegistered: row.sameAsRegistered,
  gstRegistration: row.gstRegistration || null,
});

// Pre-fill from values applied in Basic info's registration-proof review.
// Returns the form state, the keys to highlight, and the OCR address per
// address row (the address form looks up its PIN and uses the text to
// pick the locality).
const withProofValues = (baseline, pending) => {
  const values = { ...baseline.values };
  let addresses = baseline.addresses;
  const filled = [];
  const ocrAddresses = {};
  if (!pending) return { values, addresses, filled, ocrAddresses };

  for (const name of ["legalName", "incorporationDate"]) {
    if (pending[name] && pending[name] !== values[name]) {
      values[name] = pending[name];
      filled.push(name);
    }
  }

  if (pending.registeredAddress) {
    const parts = splitAddress(pending.registeredAddress);
    const index = addresses.findIndex((row) => row.type === "registered");
    if (index === -1) {
      const row = toRow({ type: "registered", ...parts });
      addresses = [...addresses, row];
      filled.push(`address:${row.key}`);
      ocrAddresses[row.key] = pending.registeredAddress;
    } else {
      const current = addresses[index];
      const changed = ["line1", "line2", "pin"].some((field) => current[field] !== parts[field]);
      if (changed) {
        // A different PIN means the place fields may be wrong too: clear
        // them so the PIN lookup can fill them.
        const place =
          current.pin === parts.pin ? {} : { country: "India", city: "", district: "", locality: "", state: "" };
        addresses = addresses.map((row, i) => (i === index ? { ...row, ...parts, ...place } : row));
        filled.push(`address:${current.key}`);
        ocrAddresses[current.key] = pending.registeredAddress;
      }
    }
  }

  return { values, addresses, filled, ocrAddresses };
};

const isIndia = (country) => !country || /^india$/i.test(country.trim());

// lookups: PIN lookup per address row key (from AddressFields).
const validate = (values, addresses, lookups = {}) => {
  const errors = {};
  const legalName = checkAs("orgName", values.legalName, "Legal name");
  if (legalName) errors.legalName = legalName;
  const tradeName = checkAs("orgName", values.tradeName, "Trade name");
  if (tradeName) errors.tradeName = tradeName;
  if (values.incorporationDate && !isRealDate(values.incorporationDate)) {
    errors.incorporationDate = "Enter a real date as DD/MM/YYYY.";
  } else if (values.incorporationDate && values.incorporationDate > todayIst()) {
    errors.incorporationDate = "Date of incorporation cannot be in the future.";
  }

  addresses.forEach((row, index) => {
    const path = (field) => `addresses.${index}.${field}`;
    if (!row.type) errors[path("type")] = "Select the address type.";
    if (row.sameAsRegistered && row.type === "corporate") return;
    if (!row.line1.trim()) errors[path("line1")] = "Enter address line 1.";
    if (!row.pin.trim()) errors[path("pin")] = "Enter the PIN code.";
    else if (isIndia(row.country)) {
      const pin = validatePin(row.pin);
      if (!pin.ok) errors[path("pin")] = pin.error;
    }
    // Several post offices for the PIN: the locality must be chosen.
    if (isIndia(row.country) && localityRequired(lookups[row.key], row) && !row.locality.trim()) {
      errors[path("locality")] = "Select the locality.";
    }
  });

  const registered = addresses.filter((row) => row.type === "registered").length;
  if (addresses.length > 0 && registered !== 1) {
    errors.addresses =
      registered === 0 ? "Mark one address as the Registered office." : "Only one address can be the Registered office.";
  }
  return errors;
};

export default function LegalSection({ company, setDirty, registerActions }) {
  const [loaded, setLoaded] = useState(null); // { baseline } once fetched
  const [loadError, setLoadError] = useState("");
  const [values, setValues] = useState(null);
  const [addresses, setAddresses] = useState([]);
  const [errors, setErrors] = useState({});
  // Keys pre-filled from Basic info's proof review (`legalName`, `address:<key>`).
  const [filled, setFilled] = useState([]);
  // Per address row key: the OCR address it was filled from, and its PIN lookup.
  const [ocrAddresses, setOcrAddresses] = useState({});
  const [lookups, setLookups] = useState({});
  // The company's GSTIN registrations ([{ _id, number, state }]).
  const [gstins, setGstins] = useState([]);
  const proofOcr = useProofOcr(company);
  const ring = (key) => (filled.includes(key) ? FILLED_RING : "");

  useEffect(() => {
    let ignore = false;
    getTaxSection(company._id)
      .then((data) => !ignore && setGstins((data.registrations || []).filter((item) => item.type === "gstin")))
      .catch(() => {});
    getLegalSection(company._id)
      .then((data) => {
        if (ignore) return;
        const baseline = fromData(company, data.addresses || []);
        const prefill = withProofValues(baseline, getPendingProofValues(company._id, "legal"));
        setLoaded({ baseline });
        setValues(prefill.values);
        setAddresses(prefill.addresses);
        setFilled(prefill.filled);
        setOcrAddresses(prefill.ocrAddresses);
      })
      .catch((error) => {
        if (!ignore) setLoadError(errMsg(error));
      });
    return () => {
      ignore = true;
    };
    // Load once per mount; the shell remounts the section per company.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company._id]);

  const baseline = loaded?.baseline;
  const dirty =
    Boolean(baseline) &&
    (JSON.stringify(values) !== JSON.stringify(baseline.values) ||
      JSON.stringify(addresses.map(payloadRow)) !== JSON.stringify(baseline.addresses.map(payloadRow)));

  const setField = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setFilled((current) => current.filter((key) => key !== name));
  };

  const setAddressField = (index, name, value) => {
    setAddresses((rows) =>
      rows.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, [name]: value };
        if (name === "gstRegistration") return { ...next, gstManual: Boolean(value) };
        // The GSTIN of the address's state is pre-selected (empty if none),
        // unless one was chosen by hand.
        if ((name === "state" || name === "sameAsRegistered") && !row.gstManual) {
          const copying = next.type === "corporate" && next.sameAsRegistered;
          const state = copying ? rows.find((item) => item.type === "registered")?.state : next.state;
          next.gstRegistration = gstinForState(gstins, state);
        }
        return next;
      })
    );
    setErrors((current) => ({ ...current, [`addresses.${index}.${name}`]: undefined, addresses: undefined }));
  };

  const addAddress = () => {
    const hasRegistered = addresses.some((row) => row.type === "registered");
    setAddresses((rows) => [...rows, toRow({ type: hasRegistered ? "branch" : "registered" })]);
  };

  const removeAddress = (index) => {
    setAddresses((rows) => rows.filter((_, i) => i !== index));
    // Error keys are by position; clear them rather than mislabel rows.
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith("addresses"))));
  };

  // -- OCR ---------------------------------------------------------------
  const readProof = () =>
    proofOcr.read((text) => {
      const found = extractCompanyFields(text);
      const rows = [];
      if (found.legalName) {
        rows.push({
          field: "legalName",
          label: "Legal name",
          extracted: found.legalName,
          current: values.legalName,
          error: found.legalName.length > 200 ? "Longer than 200 characters." : null,
        });
      }
      if (found.incorporationDate) {
        rows.push({
          field: "incorporationDate",
          label: "Date of incorporation",
          extracted: found.incorporationDate,
          extractedLabel: isoToText(found.incorporationDate),
          current: values.incorporationDate,
          currentLabel: isoToText(values.incorporationDate),
          error: found.incorporationDate > todayIst() ? "This date is in the future." : null,
        });
      } else {
        rows.push({ field: "incorporationDate", label: "Date of incorporation", absent: found.missing.incorporationDate });
      }
      return rows;
    });

  const applyOcr = (picked) => {
    setValues((current) => ({ ...current, ...picked }));
    proofOcr.discard();
  };

  // -- Save / cancel -------------------------------------------------------
  const save = async () => {
    const found = validate(values, addresses, lookups);
    if (Object.keys(found).length) {
      setErrors(found);
      throw new Error("Please fix the highlighted fields.");
    }

    try {
      const result = await saveLegalSection(company._id, {
        ...values,
        addresses: addresses.map(payloadRow),
      });
      const next = fromData(result.company, result.addresses || []);
      setLoaded({ baseline: next });
      setValues(next.values);
      setAddresses(next.addresses);
      setErrors({});
      setFilled([]);
      setOcrAddresses({});
      clearPendingProofValues(company._id, "legal");
      return result.company;
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) setErrors(fields);
      throw error;
    }
  };

  const cancel = () => {
    if (!baseline) return;
    setValues(baseline.values);
    setAddresses(baseline.addresses);
    setErrors({});
    setFilled([]);
    setOcrAddresses({});
    clearPendingProofValues(company._id, "legal");
    proofOcr.discard();
  };

  useSectionBridge({ dirty, save, cancel, setDirty, registerActions });

  if (loadError) return <Alert msg={{ type: "error", text: loadError }} />;
  if (!values) {
    return (
      <div role="status" className="card p-6 text-sm text-slate-500">
        Loading legal details…
      </div>
    );
  }

  const registered = addresses.find((row) => row.type === "registered");

  return (
    <div className="space-y-6">
      {filled.length > 0 && (
        <InfoBanner>
          The highlighted fields were filled from the registration proof in <strong>Basic info</strong>. Check them, then
          save this section to keep them, or cancel to drop them.
        </InfoBanner>
      )}

      {/* Legal identity and Addresses side by side on wide screens. */}
      <div className="grid items-start gap-[14px] xl:grid-cols-[minmax(320px,2fr)_3fr]">
      <section aria-labelledby="legal-identity" className="card space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="legal-identity" className="cp-heading">
            Legal identity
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
            className={`rounded-lg ${ring("legalName")}`}
            field={{ name: "legalName", label: "Legal name", rule: "orgName", required: true, ocr: true, maxLength: 200 }}
            value={values.legalName}
            error={errors.legalName}
            onChange={setField}
          />
          <FormField
            field={{ name: "tradeName", label: "Trade / brand name", rule: "orgName", maxLength: 200 }}
            value={values.tradeName}
            error={errors.tradeName}
            onChange={setField}
          />
          <FormField
            className={`rounded-lg ${ring("incorporationDate")}`}
            // m, not the date default s: the label and its OCR tag need the room.
            field={{ name: "incorporationDate", label: "Date of incorporation", kind: "date", size: "m", required: true, ocr: true }}
            value={values.incorporationDate}
            error={errors.incorporationDate}
            onChange={setField}
          />
        </FieldGrid>
      </section>

      <section aria-labelledby="legal-addresses" className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="legal-addresses" className="cp-heading">
            Addresses
          </h3>
          <button type="button" className="btn-secondary h-10" onClick={addAddress} disabled={addresses.length >= 30}>
            <Plus size={16} aria-hidden="true" />
            Add address
          </button>
        </div>

        {errors.addresses && <Alert msg={{ type: "error", text: errors.addresses }} />}

        {addresses.length === 0 && (
          <InfoBanner>Add the Registered office address. Every company needs exactly one.</InfoBanner>
        )}

        {addresses.map((row, index) => {
          const prefix = `address-${row.key}`;
          const copying = row.type === "corporate" && row.sameAsRegistered;
          const shown = copying && registered ? { ...row, ...Object.fromEntries(COPY_FIELDS.map((f) => [f, registered[f]])) } : row;
          const error = (field) => errors[`addresses.${index}.${field}`];

          return (
            <article
              key={row.key}
              aria-label={`Address ${index + 1}`}
              className={`cp-block space-y-3 ${ring(`address:${row.key}`)}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="w-[240px] max-w-full">
                  <FormField
                    id={`${prefix}-type`}
                    field={{ name: "type", label: "Address type", kind: "select", required: true, options: ADDRESS_TYPES }}
                    value={row.type}
                    error={error("type")}
                    onChange={(name, value) => setAddressField(index, name, value)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeAddress(index)}
                  className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-slate-500 hover:bg-red-50 hover:text-red-700"
                  aria-label={`Remove address ${index + 1} (${labelOf(ADDRESS_TYPES, row.type) || "new"})`}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  Remove
                </button>
              </div>

              {row.migratedFromEmbedded && (
                <InfoBanner>Copied from the company's earlier address record. Check it and save.</InfoBanner>
              )}

              {row.type === "corporate" && (
                <FormField
                  id={`${prefix}-same`}
                  field={{ name: "sameAsRegistered", label: "Same as registered office address", kind: "checkbox" }}
                  value={row.sameAsRegistered}
                  onChange={(name, value) => setAddressField(index, name, value)}
                  error={copying && !registered ? "Add the Registered office address first." : undefined}
                />
              )}

              <AddressFields
                idPrefix={prefix}
                value={shown}
                readOnly={copying}
                error={error}
                ocrAddress={ocrAddresses[row.key] || ""}
                onChange={(name, value) => setAddressField(index, name, value)}
                onLookup={(lookup) =>
                  setLookups((current) => (current[row.key] === lookup ? current : { ...current, [row.key]: lookup }))
                }
              />

              {gstins.length > 0 && (
                <FieldGrid>
                  <FormField
                    id={`${prefix}-gstin`}
                    field={{
                      name: "gstRegistration",
                      label: "GSTIN",
                      kind: "select",
                      size: "l",
                      options: gstinOptions(gstins),
                      placeholder: "None",
                      hint: "Pre-selected from the address's state. Optional.",
                    }}
                    value={row.gstRegistration}
                    error={error("gstRegistration")}
                    onChange={(name, value) => setAddressField(index, name, value)}
                  />
                </FieldGrid>
              )}
            </article>
          );
        })}
      </section>
      </div>
    </div>
  );
}
