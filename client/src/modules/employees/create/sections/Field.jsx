import FormField from "../../../../components/form/FormField";

// One form field bound to a path of the Create employee form: its value,
// the shared rule (characters blocked while typing, maxLength, inputMode),
// the error (after blur, or everywhere once Review is opened) and the
// Verified / Check mark. extra: FormField field props (kind, size, hint…).
export default function Field({ bind, path, label, onValue, ...extra }) {
  const b = bind(path);
  return (
    <FormField
      id={b.id}
      field={{ name: path, label, required: b.required, ...b.input, autoComplete: "off", ...extra }}
      value={b.value}
      error={b.error}
      mark={b.mark}
      onBlur={b.onBlur}
      onChange={(_, value) => {
        b.onChange(value);
        onValue?.(value);
      }}
    />
  );
}
