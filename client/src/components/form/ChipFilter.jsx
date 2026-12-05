// Row of pill toggle buttons (aria-pressed).
//   single:   value = "gst",         onChange("pf")
//   multiple: value = ["mon","tue"], onChange(["mon","tue","wed"])
// Options are strings or { value, label, count }.

const normalise = (option) =>
  typeof option === "object" ? option : { value: option, label: option };

export default function ChipFilter({
  options = [],
  value,
  onChange,
  multiple = false,
  label,
  labelledBy,
  disabled = false,
  className = "",
}) {
  const selected = multiple ? value || [] : value;

  const isPressed = (optionValue) =>
    multiple ? selected.includes(optionValue) : selected === optionValue;

  const toggle = (optionValue) => {
    if (!multiple) {
      onChange?.(optionValue);
      return;
    }

    onChange?.(
      selected.includes(optionValue)
        ? selected.filter((item) => item !== optionValue)
        : [...selected, optionValue]
    );
  };

  return (
    <div
      role="group"
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      className={`flex flex-wrap gap-2 ${className}`}
    >
      {options.map(normalise).map((option) => {
        const pressed = isPressed(option.value);

        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={pressed}
            disabled={disabled}
            onClick={() => toggle(option.value)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 disabled:cursor-not-allowed disabled:opacity-60 ${
              pressed
                ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {option.label}
            {option.count !== undefined && (
              <span className={`font-mono text-xs ${pressed ? "text-indigo-500" : "text-slate-400"}`}>
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
