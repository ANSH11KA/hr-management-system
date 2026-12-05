import { useEffect, useRef, useState } from "react";

import api, { errMsg } from "../../api";
import FormField, { FieldGrid } from "./FormField";
import { officesFor, planFromResponse } from "./addressLookup";

// Address form with PIN lookup, in the order
//   PIN, Country, State, District, Locality, City, Address line 1, Address line 2.
//
// On a valid 6-digit Indian PIN it looks the PIN up (bundled Department of
// Posts directory, no outside service) and fills Country, State, District,
// Locality and City by the rules in addressLookup.js. Fields the user typed
// in are never replaced.
//
// Props
//   value        { pin, country, state, district, locality, city, line1, line2 }
//   onChange     (field, value) for one field
//   error        (field) => message
//   idPrefix     unique per address on the page
//   readOnly     show values only (no lookup)
//   ocrAddress   full address read from a document; used to pick the
//                locality, and triggers a lookup when the form opens
//   onLookup     (lookup | null) whenever the lookup for this address changes
//                (lets the parent require a locality, see localityRequired)

const OTHER = "__other__";
const cache = new Map(); // pin -> Promise<lookup>

const fetchPin = (pin) => {
  if (!cache.has(pin)) {
    const request = api.get(`/organization/pincode/${pin}`).then((response) => {
      // Not installed yet: don't remember that, so the lookup works as soon
      // as the server has the directory.
      if (response.data?.available === false) cache.delete(pin);
      return response.data;
    });
    request.catch(() => cache.delete(pin)); // let a failed lookup be retried
    cache.set(pin, request);
  }
  return cache.get(pin);
};

const isIndia = (country) => !country || /^india$/i.test(String(country).trim());
const validPin = (pin) => /^[1-9]\d{5}$/.test(String(pin || "").trim());

export default function AddressFields({ value, onChange, error = () => undefined, idPrefix, readOnly = false, ocrAddress = "", onLookup }) {
  const pin = String(value.pin || "").trim();
  const wantsLookup = !readOnly && isIndia(value.country) && validPin(pin);

  // { pin, data } or { pin, error }
  const [result, setResult] = useState(null);
  // Fields last filled by a lookup and not edited since: a later lookup may replace them.
  const [autoFilled, setAutoFilled] = useState(() => new Set());
  const [otherLocality, setOtherLocality] = useState(false);

  // Latest values for the async lookup callback.
  const latest = useRef({ value, autoFilled, ocrAddress, onChange, onLookup });
  useEffect(() => {
    latest.current = { value, autoFilled, ocrAddress, onChange, onLookup };
  });

  // The PIN whose lookup has been applied. An address that opens with a
  // PIN is not refilled (opening a section shouldn't change it), unless it
  // came with an OCR address to place.
  const appliedPin = useRef(ocrAddress ? null : pin);

  useEffect(() => {
    if (!wantsLookup) {
      latest.current.onLookup?.(null);
      return undefined;
    }
    let ignore = false;
    fetchPin(pin)
      .then((data) => {
        if (ignore) return;
        const { value: current, autoFilled: auto, ocrAddress: ocr, onChange: change } = latest.current;
        const fillable = (field) => !String(current[field] || "").trim() || auto.has(field);
        const plan = planFromResponse({ response: data, current, fillable, ocrAddress: ocr });

        // Directory not installed on the server: not an error, the user
        // types the address.
        if (!plan) {
          setResult({ pin, unavailable: true });
          latest.current.onLookup?.(null);
          return;
        }
        setResult({ pin, data });
        latest.current.onLookup?.(data);
        if (appliedPin.current === pin) return;
        appliedPin.current = pin;

        const { patch } = plan;
        for (const [field, fieldValue] of Object.entries(patch)) change(field, fieldValue);
        setAutoFilled((set) => new Set([...set, ...Object.keys(patch)]));
        if (patch.locality) setOtherLocality(false);
      })
      .catch((failure) => {
        if (ignore) return;
        setResult({ pin, error: errMsg(failure) });
        latest.current.onLookup?.(null);
      });
    return () => {
      ignore = true;
    };
  }, [pin, wantsLookup]);

  const lookup = wantsLookup && result?.pin === pin ? result.data || null : null;
  const pinResult = wantsLookup && result?.pin === pin ? result : null;
  const lookupError = pinResult?.unavailable
    ? "PIN lookup isn't available on this server. Type the address by hand."
    : pinResult?.error || "";

  // A hand edit: the field is the user's from now on.
  const edit = (field, fieldValue) => {
    onChange(field, fieldValue);
    if (autoFilled.has(field)) {
      setAutoFilled((set) => {
        const next = new Set(set);
        next.delete(field);
        return next;
      });
    }
  };

  const id = (field) => `${idPrefix}-${field}`;
  const districts = lookup?.districts || [];
  const localityOptions = lookup ? [...new Set(officesFor(lookup, value.district).map((office) => office.name))] : [];
  const pickLocality = localityOptions.length > 1;
  const localityIsOther = pickLocality && (otherLocality || (value.locality && !localityOptions.includes(value.locality)));

  const pinHint = lookup
    ? `${lookup.state}${districts.length === 1 ? ` · ${districts[0]}` : ""} · ${lookup.offices.length} post office${lookup.offices.length === 1 ? "" : "s"}`
    : lookupError || (isIndia(value.country) ? "State, district and locality are filled from the PIN." : undefined);

  return (
    <FieldGrid>
      <FormField
        id={id("pin")}
        field={{
          name: "pin",
          label: "PIN code",
          required: true,
          mono: true,
          inputMode: "numeric",
          maxLength: 12,
          readOnly,
          hint: pinHint,
          hintTone: lookup ? "ok" : lookupError ? "warn" : undefined,
        }}
        value={value.pin}
        error={error("pin")}
        onChange={(name, fieldValue) => edit(name, fieldValue.trim())}
      />
      <FormField
        id={id("country")}
        field={{ name: "country", label: "Country", maxLength: 100, readOnly }}
        value={value.country}
        error={error("country")}
        onChange={edit}
      />
      <FormField
        id={id("state")}
        field={{ name: "state", label: "State", maxLength: 100, readOnly }}
        value={value.state}
        error={error("state")}
        onChange={edit}
      />
      {districts.length > 1 && !readOnly ? (
        <FormField
          id={id("district")}
          field={{
            name: "district",
            label: "District",
            kind: "select",
            required: true,
            placeholder: "Select district",
            options: [...new Set([...districts, ...(value.district && !districts.includes(value.district) ? [value.district] : [])])],
            hint: "This PIN covers more than one district.",
          }}
          value={value.district}
          error={error("district")}
          onChange={edit}
        />
      ) : (
        <FormField
          id={id("district")}
          field={{ name: "district", label: "District", maxLength: 100, readOnly }}
          value={value.district}
          error={error("district")}
          onChange={edit}
        />
      )}
      {pickLocality && !readOnly ? (
        <div className="min-w-0 space-y-2">
          <FormField
            id={id("locality")}
            field={{
              name: "locality",
              label: "Locality",
              kind: "select",
              required: true,
              placeholder: "Select locality",
              options: [...localityOptions, { value: OTHER, label: "Other (type it)" }],
            }}
            value={localityIsOther ? OTHER : value.locality}
            error={localityIsOther ? undefined : error("locality")}
            onChange={(name, fieldValue) => {
              if (fieldValue === OTHER) {
                setOtherLocality(true);
                edit(name, "");
              } else {
                setOtherLocality(false);
                edit(name, fieldValue);
              }
            }}
          />
          {localityIsOther && (
            <FormField
              id={id("locality-other")}
              field={{ name: "locality", label: "Other locality", required: true, maxLength: 100 }}
              value={value.locality}
              error={error("locality")}
              onChange={edit}
            />
          )}
        </div>
      ) : (
        <FormField
          id={id("locality")}
          field={{ name: "locality", label: "Locality", maxLength: 100, readOnly }}
          value={value.locality}
          error={error("locality")}
          onChange={edit}
        />
      )}
      <FormField
        id={id("city")}
        field={{ name: "city", label: "City", maxLength: 100, readOnly }}
        value={value.city}
        error={error("city")}
        onChange={edit}
      />
      <FormField
        id={id("line1")}
        field={{ name: "line1", label: "Address line 1", required: true, fullWidth: true, maxLength: 200, readOnly }}
        value={value.line1}
        error={error("line1")}
        onChange={edit}
      />
      <FormField
        id={id("line2")}
        field={{ name: "line2", label: "Address line 2", fullWidth: true, maxLength: 200, readOnly }}
        value={value.line2}
        error={error("line2")}
        onChange={edit}
      />
    </FieldGrid>
  );
}
