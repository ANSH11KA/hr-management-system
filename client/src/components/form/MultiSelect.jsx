import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

// Multi-select dropdown with checkboxes: a button that shows what is
// selected ("3 companies", "All companies", or the one name), a popup with
// a search box, "Select all" and one checkbox per option, and chips for the
// selected options under the button (each removable).
//
// options:  [{ value, label }]
// value:    [value, ...]
// onChange: (values) => void   (values keep the options' order)
// noun:     { one: "company", many: "companies" }
//
// Keyboard: on the button, Enter / Space / Down open the popup and focus
// the search box. In the popup, Up / Down move through "Select all" and the
// options, Space or Enter tick the highlighted one, Home / End jump,
// Escape closes and returns to the button, Tab closes. With a search,
// "Select all" applies to the options shown.

const matches = (option, text) => option.label.toLowerCase().includes(text.trim().toLowerCase());

export default function MultiSelect({
  id,
  options = [],
  value = [],
  onChange,
  noun = { one: "item", many: "items" },
  placeholder,
  searchPlaceholder = "Search…",
  disabled = false,
  invalid = false,
  required = false,
  describedBy,
  labelledBy,
  className = "",
}) {
  const fallbackId = useId();
  const baseId = id || fallbackId;
  const listId = `${baseId}-listbox`;
  const searchId = `${baseId}-search`;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(0); // 0 = "Select all", n = option n-1
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);

  const selected = useMemo(() => new Set(value.map(String)), [value]);
  const shown = useMemo(() => (search.trim() ? options.filter((option) => matches(option, search)) : options), [options, search]);
  const selectedOptions = options.filter((option) => selected.has(String(option.value)));
  const shownSelected = shown.filter((option) => selected.has(String(option.value))).length;
  const allShownSelected = shown.length > 0 && shownSelected === shown.length;
  const someShownSelected = shownSelected > 0 && !allShownSelected;

  const optionId = (index) => `${baseId}-option-${index}`;
  const rowCount = shown.length + 1;

  // Closed control text.
  const summary =
    selectedOptions.length === 0
      ? placeholder || `Select ${noun.many}`
      : selectedOptions.length === options.length && options.length > 1
        ? `All ${noun.many}`
        : selectedOptions.length === 1
          ? selectedOptions[0].label
          : `${selectedOptions.length} ${noun.many}`;

  const emit = (nextSet) => onChange?.(options.filter((option) => nextSet.has(String(option.value))).map((option) => option.value));

  const toggle = (option) => {
    const next = new Set(selected);
    if (next.has(String(option.value))) next.delete(String(option.value));
    else next.add(String(option.value));
    emit(next);
  };

  const toggleAllShown = () => {
    const next = new Set(selected);
    if (allShownSelected) for (const option of shown) next.delete(String(option.value));
    else for (const option of shown) next.add(String(option.value));
    emit(next);
  };

  const activate = (index) => (index === 0 ? toggleAllShown() : shown[index - 1] && toggle(shown[index - 1]));

  const openPopup = () => {
    if (disabled) return;
    setSearch("");
    setActive(0);
    setOpen(true);
  };

  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };

  // Focus the search box when the popup opens.
  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  // Keep the highlighted row in view.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView({ block: "nearest" });
  });

  // Close on a click outside.
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  const onButtonKey = (event) => {
    if (["Enter", " ", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      openPopup();
    }
  };

  const onPopupKey = (event) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActive((index) => Math.min(index + 1, rowCount - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActive((index) => Math.max(index - 1, 0));
        break;
      case "Home":
        if (event.target === searchRef.current && search) return; // move the caret instead
        event.preventDefault();
        setActive(0);
        break;
      case "End":
        if (event.target === searchRef.current && search) return;
        event.preventDefault();
        setActive(rowCount - 1);
        break;
      case "Enter":
        event.preventDefault();
        activate(active);
        break;
      case " ":
        // A space in the search box is text, unless nothing is typed yet.
        if (event.target === searchRef.current && search) return;
        event.preventDefault();
        activate(active);
        break;
      case "Escape":
        event.preventDefault();
        close();
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
    }
  };

  const borderClass = invalid ? "border-red-400 focus:border-red-500 focus:ring-red-100" : "";
  const countText = `${selectedOptions.length} of ${options.length} ${noun.many} selected`;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        id={baseId}
        type="button"
        className={`field-control flex w-full items-center justify-between gap-2 text-left ${borderClass} ${
          selectedOptions.length ? "text-slate-900" : "text-slate-400"
        }`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-labelledby={labelledBy ? `${labelledBy} ${baseId}` : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openPopup())}
        onKeyDown={onButtonKey}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className="absolute left-0 right-0 z-30 mt-1 rounded-xl border border-slate-200 bg-white p-2 shadow-lg"
          onKeyDown={onPopupKey}
        >
          <div className="relative mb-2">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              id={searchId}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={optionId(active)}
              aria-label={`Search ${noun.many}`}
              className="field-control h-9 pl-9 text-sm"
              placeholder={searchPlaceholder}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setActive(0);
              }}
            />
          </div>

          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-multiselectable="true"
            aria-label={noun.many}
            className="max-h-64 overflow-y-auto"
          >
            <Row
              id={optionId(0)}
              label={search.trim() ? `Select all shown (${shown.length})` : "Select all"}
              checked={allShownSelected}
              mixed={someShownSelected}
              active={active === 0}
              disabled={!shown.length}
              strong
              onPick={() => {
                setActive(0);
                toggleAllShown();
              }}
            />
            {shown.map((option, index) => (
              <Row
                key={option.value}
                id={optionId(index + 1)}
                label={option.label}
                checked={selected.has(String(option.value))}
                active={active === index + 1}
                onPick={() => {
                  setActive(index + 1);
                  toggle(option);
                }}
              />
            ))}
          </ul>
          {!shown.length && <p className="px-3 py-2 text-sm text-slate-500">No {noun.many} match “{search.trim()}”.</p>}
          <p className="sr-only" aria-live="polite">
            {countText}
          </p>
        </div>
      )}

      {selectedOptions.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`Selected ${noun.many}`}>
          {selectedOptions.map((option) => (
            <li key={option.value}>
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 py-0.5 pl-2.5 pr-1 text-xs font-medium text-indigo-700">
                {option.label}
                {!disabled && (
                  <button
                    type="button"
                    className="rounded-full p-0.5 hover:bg-indigo-100 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                    aria-label={`Remove ${option.label}`}
                    onClick={() => toggle(option)}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// One row of the listbox: a checkbox look, the option's label.
function Row({ id, label, checked, mixed = false, active, disabled = false, strong = false, onPick }) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={checked}
      aria-checked={mixed ? "mixed" : checked}
      aria-disabled={disabled || undefined}
      className={`flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${
        active ? "bg-indigo-50" : "hover:bg-slate-50"
      } ${strong ? "border-b border-slate-100 font-semibold text-slate-800" : "text-slate-700"} ${disabled ? "cursor-default opacity-50" : ""}`}
      // Keep focus in the search box.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => !disabled && onPick()}
    >
      <span
        aria-hidden="true"
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
          checked || mixed ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white"
        }`}
      >
        {checked ? <Check size={12} strokeWidth={3} /> : mixed ? <span className="h-0.5 w-2 rounded bg-white" /> : null}
      </span>
      <span className="truncate">{label}</span>
    </li>
  );
}
