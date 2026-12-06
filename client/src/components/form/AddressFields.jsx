import { useEffect, useRef, useState } from "react";

import api, { errMsg } from "../../api";
import FormField, { FieldGrid } from "./FormField";
import {
  LOCALITY_SOURCE_LABELS,
  filterLocalities,
  officeSuggestions,
  officesFor,
  planFromResponse,
  suggestionsForDistrict,
} from "./addressLookup";

// Address form with PIN lookup, in the order
//   PIN, Country, State, District, Locality, City, Address line 1, Address line 2.
//
// On a valid 6-digit Indian PIN it looks the PIN up (bundled Department of
// Posts directory, no outside service) and fills Country, State, District,
// Locality and City by the rules in addressLookup.js. Fields the user typed
// in are never replaced. Locality is a combobox: post offices, localities
// already saved for the PIN and LGD places (GET .../localities), filtered as
// you type; any text is accepted.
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
//   optional     the address may be left empty: PIN and line 1 aren't
//                marked required
//   lineMaxLength  longest address line (default 200)
// Stored addresses with other key names: see addressMapping.js.

const cache = new Map(); // pin -> Promise<lookup>
// pin -> { at, request }: suggestions include what was saved recently, so
// they are kept for a minute only.
const localityCache = new Map();
const LOCALITY_TTL = 60 * 1000;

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

const fetchLocalities = (pin) => {
  const hit = localityCache.get(pin);
  if (hit && Date.now() - hit.at < LOCALITY_TTL) return hit.request;
  const request = api.get(`/organization/pincode/${pin}/localities`).then((response) => response.data?.localities || []);
  request.catch(() => localityCache.delete(pin));
  localityCache.set(pin, { at: Date.now(), request });
  return request;
};

const isIndia = (country) => !country || /^india$/i.test(String(country).trim());
const validPin = (pin) => /^[1-9]\d{5}$/.test(String(pin || "").trim());

export default function AddressFields({
  value,
  onChange,
  error = () => undefined,
  idPrefix,
  readOnly = false,
  ocrAddress = "",
  onLookup,
  optional = false,
  lineMaxLength = 200,
  // (key) => extra FormField props, e.g. { onBlur, mark }
  fieldProps = () => ({}),
}) {
  const pin = String(value.pin || "").trim();
  const wantsLookup = !readOnly && isIndia(value.country) && validPin(pin);

  // { pin, data } or { pin, error }
  const [result, setResult] = useState(null);
  // Fields last filled by a lookup and not edited since: a later lookup may replace them.
  const [autoFilled, setAutoFilled] = useState(() => new Set());
  // { pin, items } from GET /organization/pincode/:pin/localities
  const [suggested, setSuggested] = useState(null);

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

  // Locality suggestions. On failure the lookup's post offices are used.
  useEffect(() => {
    if (!wantsLookup) return undefined;
    let ignore = false;
    fetchLocalities(pin)
      .then((items) => !ignore && setSuggested({ pin, items }))
      .catch(() => !ignore && setSuggested(null));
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
  // Several post offices: the locality is required (see localityRequired).
  const pickLocality = Boolean(lookup) && officesFor(lookup, value.district).length > 1;
  const suggestions = suggestionsForDistrict(
    suggested?.pin === pin ? suggested.items : officeSuggestions(lookup),
    districts.length > 1 ? value.district : ""
  );
  const localityOptions = suggestions.map((item) => ({
    value: item.name,
    name: item.name,
    tag: LOCALITY_SOURCE_LABELS[item.source],
    detail: item.source === "saved" && item.count > 1 ? `${item.count}×` : undefined,
  }));

  // Only a failed lookup needs words under the PIN: a successful one shows
  // in the filled State / District / Locality fields themselves.
  const pinHint = lookup ? undefined : lookupError || undefined;

  return (
    <FieldGrid>
      <FormField
        id={id("pin")}
        field={{
          name: "pin",
          label: "PIN code",
          required: !optional,
          mono: true,
          inputMode: "numeric",
          maxLength: 12,
          readOnly,
          hint: pinHint,
          hintTone: lookupError ? "warn" : undefined,
        }}
        value={value.pin}
        error={error("pin")}
        {...fieldProps("pin")}
        onChange={(name, fieldValue) => edit(name, fieldValue.trim())}
      />
      <FormField
        id={id("country")}
        field={{ name: "country", label: "Country", maxLength: 100, readOnly }}
        value={value.country}
        error={error("country")}
        {...fieldProps("country")}
        onChange={edit}
      />
      <FormField
        id={id("state")}
        field={{ name: "state", label: "State", maxLength: 100, readOnly }}
        value={value.state}
        error={error("state")}
        {...fieldProps("state")}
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
        {...fieldProps("district")}
          onChange={edit}
        />
      ) : (
        <FormField
          id={id("district")}
          field={{ name: "district", label: "District", maxLength: 100, readOnly }}
          value={value.district}
          error={error("district")}
        {...fieldProps("district")}
          onChange={edit}
        />
      )}
      <FormField
        id={id("locality")}
        field={{
          name: "locality",
          label: "Locality",
          kind: wantsLookup ? "combobox" : "text",
          required: pickLocality,
          maxLength: 100,
          readOnly,
          options: localityOptions,
          filter: filterLocalities,
          placeholder: wantsLookup ? "Type or pick a locality" : undefined,
          emptyText: "No match. What you type will be used.",
          noOptionsText: "No suggestions for this PIN yet. Type the locality.",
        }}
        value={value.locality}
        error={error("locality")}
        {...fieldProps("locality")}
        onChange={edit}
      />
      <FormField
        id={id("city")}
        field={{ name: "city", label: "City", maxLength: 100, readOnly }}
        value={value.city}
        error={error("city")}
        {...fieldProps("city")}
        onChange={edit}
      />
      <FormField
        id={id("line1")}
        field={{ name: "line1", label: "Address line 1", required: !optional, fullWidth: true, maxLength: lineMaxLength, readOnly }}
        value={value.line1}
        error={error("line1")}
        {...fieldProps("line1")}
        onChange={edit}
      />
      <FormField
        id={id("line2")}
        field={{ name: "line2", label: "Address line 2", fullWidth: true, maxLength: lineMaxLength, readOnly }}
        value={value.line2}
        error={error("line2")}
        {...fieldProps("line2")}
        onChange={edit}
      />
    </FieldGrid>
  );
}
