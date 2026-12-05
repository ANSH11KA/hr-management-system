import { useState } from "react";
import { CheckCircle2, Eye, EyeOff, TriangleAlert } from "lucide-react";

import ChipFilter from "./ChipFilter";
import Combobox from "./Combobox";
import FileDrop from "./FileDrop";

// Config-driven form field (Company Profile spec §3).
//
// field: {
//   name, label, kind, required, ocr, readOnly, options, hint, hintTone,
//   fullWidth, placeholder, mono, multiple (file), rows (textarea),
//   autoComplete, inputMode, maxLength
// }
// kind: text | email | tel | url | date | secret | select | textarea |
//       file | chips | checkbox | combobox
// combobox: free text with suggestions; options [{ value, label, tag,
//   detail }], optional filter(options, text), emptyText, noOptionsText.
// hintTone: ok | warn | error
//
// onChange(name, value). `error` overrides the hint and is shown in red.

const INPUT_TYPES = { text: "text", email: "email", tel: "tel", url: "url", date: "date" };

const HINT_TONES = {
  ok: { className: "text-tone-ok-fg", Icon: CheckCircle2 },
  warn: { className: "text-tone-warn-fg", Icon: TriangleAlert },
  error: { className: "text-red-700", Icon: TriangleAlert },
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
export default function FormField({ field, value, onChange, error, disabled = false, id: idProp, fileProps }) {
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

  const id = idProp || `field-${name}`;
  const labelId = `${id}-label`;
  const messageId = `${id}-message`;

  const message = error || hint;
  const tone = error ? "error" : hintTone;
  const toneStyle = HINT_TONES[tone];
  const describedBy = message ? messageId : undefined;
  const invalid = Boolean(error);
  const set = (next) => onChange?.(name, next);

  const controlClass = `field-control ${mono ? "font-mono" : ""} ${readOnly ? "field-readonly" : ""} ${
    invalid ? "border-red-400 focus:border-red-500 focus:ring-red-100" : ""
  }`;

  const common = {
    id,
    disabled,
    readOnly,
    required,
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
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
          className={`w-full ${readOnly ? "field-readonly" : ""} ${invalid ? "border-red-400" : ""}`}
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

    case "checkbox":
      return (
        <div className={fullWidth ? "col-span-full" : ""}>
          <label htmlFor={id} className="flex min-h-[42px] cursor-pointer items-center gap-2.5 text-sm text-slate-700">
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
            <p id={messageId} className={`mt-1 text-xs ${toneStyle?.className || "text-slate-500"}`}>
              {message}
            </p>
          )}
        </div>
      );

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
          onChange={(event) => set(event.target.value)}
        />
      );
  }

  // Groups (chips) are labelled by id; everything else uses htmlFor.
  const LabelTag = kind === "chips" ? "span" : "label";
  const ToneIcon = toneStyle?.Icon;

  return (
    <div className={`min-w-0 ${fullWidth ? "col-span-full" : ""}`}>
      <LabelTag
        id={labelId}
        htmlFor={kind === "chips" ? undefined : id}
        className="mb-1.5 flex items-center gap-1 text-sm font-medium text-slate-700"
      >
        <span>
          {label}
          {required && <RequiredMark />}
        </span>
        {ocr && <OcrTag />}
      </LabelTag>

      {control}

      {message && (
        <p
          id={messageId}
          role={error ? "alert" : undefined}
          className={`mt-1.5 flex items-start gap-1 text-xs ${toneStyle?.className || "text-slate-500"}`}
        >
          {ToneIcon && <ToneIcon size={13} aria-hidden="true" className="mt-px shrink-0" />}
          <span>{message}</span>
        </p>
      )}
    </div>
  );
}

// Field grid (spec §2): auto-fill columns of at least 240px, 20px/24px gaps.
export function FieldGrid({ children, className = "" }) {
  return (
    <div data-field-grid className={`grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-x-6 gap-y-5 ${className}`}>
      {children}
    </div>
  );
}

// Renders a list of field configs against a values/errors object.
export function FormFields({ fields, values = {}, errors = {}, onChange, disabled = false, idPrefix = "" }) {
  return (
    <FieldGrid>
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
