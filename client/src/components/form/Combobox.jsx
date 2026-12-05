import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

// Text input with a filtered suggestion list (ARIA combobox, list
// autocomplete). Any text is a valid value; a suggestion just fills it in.
//
// options: [{ value, label?, tag?, detail? }]  (value doubles as the key)
// filter:  (options, text) => options          (default: contains, any case)
//
// Opening the list (focus, click, arrow keys, the chevron) shows every
// option; typing filters it. Keys: Up/Down move, Enter picks, Escape closes.

const defaultFilter = (options, text) => {
  const needle = String(text || "").trim().toLowerCase();
  return needle ? options.filter((option) => String(option.label ?? option.value).toLowerCase().includes(needle)) : options;
};

export default function Combobox({
  id,
  value,
  onChange,
  options = [],
  filter = defaultFilter,
  className = "",
  placeholder,
  maxLength,
  required,
  disabled,
  describedBy,
  invalid,
  emptyText = "No suggestions. What you type will be used.",
  noOptionsText = "No suggestions. Type a value.",
}) {
  const fallbackId = useId();
  const listId = `${id || fallbackId}-listbox`;
  const [open, setOpen] = useState(false);
  // Text to filter by: only what was typed since the list opened.
  const [filterText, setFilterText] = useState("");
  const [active, setActive] = useState(-1);
  const listRef = useRef(null);

  const shown = open ? filter(options, filterText) : [];
  const activeOption = active >= 0 ? shown[active] : null;
  const optionId = (index) => `${listId}-${index}`;

  useEffect(() => {
    if (active < 0) return;
    listRef.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView({ block: "nearest" });
  });

  const openList = () => {
    if (disabled || open) return;
    setFilterText("");
    setActive(-1);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const pick = (option) => {
    onChange(option.value);
    close();
  };

  const onKeyDown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      if (!shown.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + shown.length) % shown.length);
    } else if (event.key === "Enter" && open && activeOption) {
      event.preventDefault(); // pick, don't submit the form
      pick(activeOption);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      close();
    }
  };

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={activeOption ? optionId(active) : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        className={`${className} pr-9`}
        value={value ?? ""}
        placeholder={placeholder}
        maxLength={maxLength}
        required={required}
        disabled={disabled}
        onFocus={openList}
        onClick={openList}
        onBlur={close}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          onChange(event.target.value);
          setFilterText(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={open ? "Hide suggestions" : "Show suggestions"}
        disabled={disabled}
        // Keep focus in the input.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (open ? close() : openList())}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400 hover:text-slate-600"
      >
        <ChevronDown size={16} aria-hidden="true" />
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          <ul ref={listRef} id={listId} role="listbox" className="max-h-64 overflow-y-auto py-1">
            {shown.map((option, index) => (
              <li
                key={`${option.value}-${option.tag || ""}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                // mousedown, not click: runs before the input's blur closes the list.
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(option);
                }}
                onMouseMove={() => index !== active && setActive(index)}
                className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${
                  index === active ? "bg-indigo-50 text-indigo-900" : "text-slate-700"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{option.label ?? option.value}</span>
                {option.detail && <span className="shrink-0 text-xs text-slate-400">{option.detail}</span>}
                {option.tag && (
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {option.tag}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {!shown.length && <p className="px-3 py-2 text-xs text-slate-500">{options.length ? emptyText : noOptionsText}</p>}
        </div>
      )}
    </div>
  );
}
