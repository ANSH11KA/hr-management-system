import { createContext, useContext, useState } from "react";
import { CheckCircle2, Eye, EyeOff, TriangleAlert } from "lucide-react";

import ChipFilter from "./ChipFilter";
import MultiSelect from "./MultiSelect";
import Combobox from "./Combobox";
import DateInput from "./DateInput";
import { RULES, isRealDate, withLabel } from "../../shared/fieldRules.js";
import FileDrop from "./FileDrop";

// Config-driven form field (Company Profile spec §3).
//
// field: {
//   name, label, kind, required, ocr, readOnly, options, hint, hintTone,
//   fullWidth, placeholder, mono, multiple (file), rows (textarea),
//   autoComplete, inputMode, maxLength, min, max, step (time / number),
//   size (xs | s | m | l | xl | full)
// }
// kind: text | email | tel | url | date | time | number | secret | select |
//       textarea | file | chips | checkbox | combobox
// combobox: free text with suggestions; options [{ value, label, tag,
//   detail }], optional filter(options, text), emptyText, noOptionsText.
// hintTone: ok | warn | error
//
// onChange(name, value). `error` overrides the hint and is shown in red.

const INPUT_TYPES = { text: "text", email: "email", tel: "tel", url: "url", date: "date", time: "time", number: "number" };

// Field widths (the one size map every form follows). Inside a FieldGrid
// (a left-aligned flex-wrap row) each field gets a fixed width from its
// content; max-width 100% lets it shrink on small screens.
// Order: field.size, then the field's name, then fullWidth, then its kind.
const FIELD_SIZES ={ xs: 120, s: 180, m: 240, l: 360, xl: 480, full: "100%" };

const SIZE_BY_KIND = {
  text: "m",
  email: "l",
  url: "l",
  tel: "s",
  date: "s",
  time: "s",
  number: "s",
  select: "m",
  combobox: "m",
  secret: "m",
  file: "l",
  checkbox: "l",
  chips: "full",
  textarea: "xl",
};

const SIZE_BY_NAME = {
  pin: "s",
  pan: "s",
  tan: "s",
  ifsc: "s",
  lin: "s",
  companyStatus: "s",
  dateFormat: "s",
  language: "s",
  financialYearEnd: "s",
  cin: "m",
  registrationNumber: "m", // CIN / LLPIN / registration no. in Basic info
  udyam: "m",
  accountNumber: "m",
  confirmAccountNumber: "m",
  locality: "m",
  designation: "m",
  primaryDesignation: "m",
  name: "l", // display name, signatory name, document name
  entityType: "l",
  holderName: "l",
  timezone: "l",
  legalName: "xl",
  line1: "xl",
  line2: "xl",
  description: "xl",
};

const fieldSize = (field) =>
  field.size || SIZE_BY_NAME[field.name] || (field.fullWidth ? "full" : SIZE_BY_KIND[field.kind || "text"] || "m");

// FieldGrid tells its fields which layout they are in: "row" (sized,
// flex-wrap) or "grid" (legacy stretching columns, for pages outside
// Company Profile that still use it).
const FieldLayoutContext = createContext("grid");

const sizeStyle = (layout, field) => {
  if (layout !== "row") return undefined;
  const width = FIELD_SIZES[fieldSize(field)] ?? FIELD_SIZES.m;
  return { width: typeof width === "number" ? `${width}px` : width, maxWidth: "100%" };
};

const HINT_TONES = {
  ok: { className: "text-tone-ok-fg", Icon: CheckCircle2 },
  warn: { className: "text-tone-warn-fg", Icon: TriangleAlert },
  error: { className: "font-medium text-error", Icon: TriangleAlert },
};

const toOption = (option) =>
  typeof option === "object" ? option : { value: option, label: option };

function RequiredMark() {
  return (
    <>
      <span aria-hidden="true" className="ml-0.5 text-required">*</span>
      <span className="sr-only"> (required)</span>
    </>
  );
}

function OcrTag() {
  return (
    <span
      title="Can be filled from an uploaded document"
      className="ml-auto rounded bg-indigo-50 px-1.5 py-px font-mono text-[10px] font-semibold tracking-wide text-indigo-700"
    >
      OCR
    </span>
  );
}

function VerifiedTag({ source }) {
  return (
    <span
      title={`Read from ${source} and checked. Editing removes this mark.`}
      className="ml-auto inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-px text-[10px] font-semibold text-emerald-700"
    >
      <CheckCircle2 size={11} aria-hidden="true" />
      Verified · {source}
    </span>
  );
}

function SecretInput({ id, value, onChange, readOnly, disabled, describedBy, invalid, field }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? "text" : "password"}
        className={`field-control pr-11 font-mono ${readOnly ? "field-readonly" : ""}`}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        readOnly={readOnly}
        disabled={disabled}
        required={field.required}
        placeholder={field.placeholder}
        autoComplete={field.autoComplete || "off"}
        inputMode={field.inputMode}
        maxLength={field.maxLength}
        spellCheck={false}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? `Hide ${field.label}` : `Show ${field.label}`}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

// fileProps: extra FileDrop props for kind "file" (accept, mimeTypes, limitsText).
// className: extra classes on the field's outer box (e.g. a highlight ring).
// onBlur(name): when focus leaves the control (validate on blur).
// field.rule: a shared field rule (shared/fieldRules.js RULES key, e.g.
//    "orgName", "place", "docNumber"): characters the field can't contain
//    are blocked while typing, and its check runs when focus leaves the
//    field (shown in red, aria-invalid) unless the form already gives an error.
// mark: { state: "verified", source } (green border and "Verified · <source>")
//    or { state: "check", reason } (amber border and the reason; an error wins).
export default function FormField({ field, value, onChange, onBlur, error, mark, disabled = false, id: idProp, fileProps, className = "" }) {
  const layout = useContext(FieldLayoutContext);
  const style = sizeStyle(layout, field);
  const {
    name,
    label,
    kind = "text",
    required = false,
    ocr = false,
    readOnly = false,
    options = [],
    hint,
    hintTone,
    fullWidth = false,
    placeholder,
    mono = false,
  } = field;

  // Shared rule: block characters while typing, check on blur.
  const rule = field.rule ? withLabel(RULES[field.rule], label) : null;
  const [blurError, setBlurError] = useState("");
  if (field.rule && !RULES[field.rule]) throw new Error(`Unknown field rule: ${field.rule}`);
  const ruleError = !readOnly ? blurError : "";
  error = error || ruleError || undefined;

  const id = idProp || `field-${name}`;
  const labelId = `${id}-label`;
  const messageId = `${id}-message`;

  const checking = !error && mark?.state === "check";
  const verified = !error && mark?.state === "verified";
  const message = error || (checking ? `Check: ${mark.reason}` : hint);
  const tone = error ? "error" : checking ? "warn" : hintTone;
  const toneStyle = HINT_TONES[tone];
  const describedBy = message ? messageId : undefined;
  const invalid = Boolean(error);
  const set = (next) => {
    if (blurError) setBlurError("");
    if (rule && typeof next === "string") onChange?.(name, rule.clean(next));
    else onChange?.(name, next);
  };

  const controlClass = `field-control ${mono ? "font-mono" : ""} ${readOnly ? "field-readonly" : ""} ${
    invalid
      ? "border-error focus:border-error focus:ring-tone-danger-bg"
      : checking
        ? "border-amber-400 focus:border-amber-500 focus:ring-amber-100"
        : verified
          ? "border-emerald-500 focus:border-emerald-600 focus:ring-emerald-100"
          : ""
  }`;

  const common = {
    id,
    disabled,
    readOnly,
    required,
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
    onBlur:
      onBlur || rule || kind === "date"
        ? () => {
            if (rule) setBlurError(rule.check(value ?? ""));
            // A date typed incompletely or impossible (31/02/2020).
            if (kind === "date" && value && !isRealDate(value)) setBlurError("Enter a real date as DD/MM/YYYY.");
            onBlur?.(name);
          }
        : undefined,
  };

  let control;

  switch (kind) {
    case "select":
      control = (
        <select
          {...common}
          // <select> has no read-only mode; disable it but keep read-only styling.
          disabled={disabled || readOnly}
          readOnly={undefined}
          className={controlClass}
          value={value ?? ""}
          onChange={(event) => set(event.target.value)}
        >
          <option value="" disabled={required}>
            {placeholder || "Select…"}
          </option>
          {options.map(toOption).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
      break;

    case "combobox":
      control = readOnly ? (
        <input {...common} type="text" className={controlClass} value={value ?? ""} />
      ) : (
        <Combobox
          id={id}
          className={controlClass}
          value={value}
          onChange={set}
          options={options}
          filter={field.filter}
          placeholder={placeholder}
          maxLength={field.maxLength}
          required={required}
          disabled={disabled}
          describedBy={describedBy}
          invalid={invalid}
          emptyText={field.emptyText}
          noOptionsText={field.noOptionsText}
        />
      );
      break;

    case "textarea":
      control = (
        <textarea
          {...common}
          rows={field.rows || 4}
          maxLength={field.maxLength}
          placeholder={placeholder}
          className={`w-full ${readOnly ? "field-readonly" : ""} ${invalid ? "border-error" : ""}`}
          value={value ?? ""}
          onChange={(event) => set(event.target.value)}
        />
      );
      break;

    case "secret":
      control = (
        <SecretInput
          id={id}
          field={field}
          value={value}
          onChange={set}
          readOnly={readOnly}
          disabled={disabled}
          describedBy={describedBy}
          invalid={invalid}
        />
      );
      break;

    case "file":
      control = (
        <FileDrop
          id={id}
          value={value}
          onChange={set}
          multiple={field.multiple}
          disabled={disabled || readOnly}
          describedBy={describedBy}
          invalid={invalid}
          {...fileProps}
        />
      );
      break;

    case "chips":
      control = (
        <ChipFilter
          multiple
          labelledBy={labelId}
          options={options}
          value={value || []}
          onChange={set}
          disabled={disabled || readOnly}
        />
      );
      break;

    // Several values from a long list (MultiSelect.jsx). field.noun:
    // { one, many } for "3 companies" / "All companies".
    case "multiselect":
      control = (
        <MultiSelect
          id={id}
          labelledBy={labelId}
          options={options.map(toOption)}
          value={value || []}
          onChange={set}
          noun={field.noun}
          placeholder={placeholder}
          searchPlaceholder={field.searchPlaceholder}
          required={required}
          disabled={disabled || readOnly}
          invalid={invalid}
          describedBy={describedBy}
        />
      );
      break;

    case "checkbox":
      return (
        <div style={style} className={`${fullWidth ? "col-span-full" : ""} ${className}`}>
          <label htmlFor={id} className="flex min-h-8 cursor-pointer items-center gap-2 text-ui text-ink">
            <input
              {...common}
              type="checkbox"
              // readOnly is ignored on checkboxes; block changes instead.
              readOnly={undefined}
              disabled={disabled || readOnly}
              className="h-4 w-4 rounded border-slate-300 p-0 accent-indigo-600"
              checked={Boolean(value)}
              onChange={(event) => set(event.target.checked)}
            />
            <span>
              {label}
              {required && <RequiredMark />}
            </span>
          </label>
          {message && (
            <p id={messageId} className={`mt-1 text-label ${toneStyle?.className || "text-ink-muted"}`}>
              {message}
            </p>
          )}
        </div>
      );

    // DD/MM/YYYY, typed or picked from a calendar; the value stays ISO.
    case "date":
      control = (
        <DateInput
          {...common}
          className={controlClass}
          value={value ?? ""}
          placeholder={placeholder || "DD/MM/YYYY"}
          min={field.min}
          max={field.max}
          onChange={set}
        />
      );
      break;

    default:
      control = (
        <input
          {...common}
          type={INPUT_TYPES[kind] || "text"}
          className={controlClass}
          value={value ?? ""}
          placeholder={placeholder}
          autoComplete={field.autoComplete}
          inputMode={field.inputMode}
          maxLength={field.maxLength}
          min={field.min}
          max={field.max}
          step={field.step}
          onChange={(event) => set(event.target.value)}
        />
      );
  }

  // Groups (chips) are labelled by id; everything else uses htmlFor.
  const LabelTag = kind === "chips" ? "span" : "label";
  const ToneIcon = toneStyle?.Icon;

  return (
    <div style={style} className={`min-w-0 ${fullWidth ? "col-span-full" : ""} ${className}`}>
      <LabelTag
        id={labelId}
        htmlFor={kind === "chips" ? undefined : id}
        className="mb-1 flex items-center gap-1 text-label font-semibold text-ink-label"
      >
        <span>
          {label}
          {required && <RequiredMark />}
        </span>
        {verified ? <VerifiedTag source={mark.source} /> : ocr && <OcrTag />}
      </LabelTag>

      {control}

      {message && (
        <p
          id={messageId}
          role={error ? "alert" : undefined}
          className={`mt-1 flex items-start gap-1 text-label ${toneStyle?.className || "text-ink-muted"}`}
        >
          {ToneIcon && <ToneIcon size={13} aria-hidden="true" className="mt-px shrink-0" />}
          <span>{message}</span>
        </p>
      )}
    </div>
  );
}

// Field row: left-aligned flex-wrap, gaps 14px (rows) / 20px (columns);
// each FormField takes its width from the size map above.
// layout="grid": the older stretching columns (240px min), for pages
// outside Company Profile that haven't moved to sizes.
export function FieldGrid({ children, className = "", layout = "row" }) {
  return (
    <FieldLayoutContext.Provider value={layout}>
      {layout === "row" ? (
        <div data-field-row className={`flex flex-wrap items-start gap-x-5 gap-y-[14px] ${className}`}>
          {children}
        </div>
      ) : (
        <div data-field-grid className={`grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-x-6 gap-y-5 ${className}`}>
          {children}
        </div>
      )}
    </FieldLayoutContext.Provider>
  );
}

// A non-FormField item in a field row (custom control, note) with a size
// from the same map.
export function FieldSlot({ size = "m", className = "", children }) {
  const width = FIELD_SIZES[size] ?? FIELD_SIZES.m;
  return (
    <div style={{ width: typeof width === "number" ? `${width}px` : width, maxWidth: "100%" }} className={`min-w-0 ${className}`}>
      {children}
    </div>
  );
}

// Renders a list of field configs against a values/errors object.
export function FormFields({ fields, values = {}, errors = {}, onChange, disabled = false, idPrefix = "", layout }) {
  return (
    <FieldGrid layout={layout}>
      {fields.map((field) => (
        <FormField
          key={field.name}
          id={idPrefix ? `${idPrefix}-${field.name}` : undefined}
          field={field}
          value={values[field.name]}
          error={errors[field.name]}
          onChange={onChange}
          disabled={disabled}
        />
      ))}
    </FieldGrid>
  );
}
