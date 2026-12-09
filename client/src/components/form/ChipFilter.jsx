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
            className={`inline-flex h-7 items-center gap-1.5 rounded-chip border px-3 text-label font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-60 ${
              pressed
                ? "border-accent bg-accent-soft text-accent"
                : "border-control bg-surface text-ink-label hover:border-control-hover"
            }`}
          >
            {option.label}
            {option.count !== undefined && (
              <span className={`font-mono text-xs ${pressed ? "text-accent" : "text-ink-muted"}`}>
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
