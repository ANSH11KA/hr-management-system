import { useRef, useState } from "react";
import { CalendarDays } from "lucide-react";

import { isoToText, maskDateText, textToIso } from "./dateText.js";

// A date typed as DD/MM/YYYY (slashes are added while typing) or picked
// from the browser's calendar. value and onChange use ISO YYYY-MM-DD; an
// incomplete or impossible date is passed on as typed, so the form's
// validation can report it.
export default function DateInput({ id, value, onChange, className, readOnly, disabled, min, max, placeholder = "DD/MM/YYYY", ...rest }) {
  const pickerRef = useRef(null);
  const [text, setText] = useState(() => isoToText(value));
  const [shownValue, setShownValue] = useState(value);

  // A new value from outside (OCR, reset): show it.
  if (value !== shownValue) {
    setShownValue(value);
    if (textToIso(text) !== (value ?? "")) setText(isoToText(value));
  }

  const type = (typed) => {
    const next = maskDateText(typed);
    setText(next);
    const iso = textToIso(next);
    setShownValue(iso);
    onChange(iso);
  };

  const openPicker = () => {
    const picker = pickerRef.current;
    if (!picker) return;
    try {
      picker.showPicker();
    } catch {
      picker.focus();
      picker.click();
    }
  };

  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") ? value : "";

  return (
    <div className="relative">
      <input
        {...rest}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        placeholder={placeholder}
        className={`${className} pr-10`}
        value={text}
        readOnly={readOnly}
        disabled={disabled}
        onChange={(event) => type(event.target.value)}
      />
      {!readOnly && !disabled && (
        <>
          <button
            type="button"
            onClick={openPicker}
            aria-label="Choose a date from the calendar"
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
          >
            <CalendarDays size={16} aria-hidden="true" />
          </button>
          {/* The browser's calendar, opened by the button; never shown. */}
          <input
            ref={pickerRef}
            type="date"
            tabIndex={-1}
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0"
            value={iso}
            min={min}
            max={max}
            onChange={(event) => {
              setText(isoToText(event.target.value));
              setShownValue(event.target.value);
              onChange(event.target.value);
            }}
          />
        </>
      )}
    </div>
  );
}
