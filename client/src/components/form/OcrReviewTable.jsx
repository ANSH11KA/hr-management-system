import { useState } from "react";

import StatusBadge from "../shared/StatusBadge";

// Review values read from a document before they touch the form (spec §3).
// rows: [{ field, label, extracted, current, error?, extractedLabel?, currentLabel? }]
//   extractedLabel / currentLabel: optional display text (e.g. an option label
//   for a select value); comparison and onApply use the raw values.
//   error: the extracted value failed validation; it cannot be applied.
//   warning: shown under the value; the row can still be applied, but
//     isn't ticked by default.
//   repaired: a look-alike character was changed (e.g. 7 -> Z); shown as a
//     warning, not ticked by default.
//   destination: where the value goes when it isn't this form ("Goes to: …").
//   current: undefined when there is nothing to compare against here; the
//     row then shows "Suggestion".
//   absent: why the value isn't in the document ("The registered office
//     address isn't on this document."); shown instead of a value, never applied.
// onApply({ field: extracted, ... }) gets only the ticked rows.
// Nothing is saved: applying fills the form, and the section's Save does the rest.

const REPAIRED_WARNING = "Some characters were corrected from the scan. Check it against the document before ticking.";

const same = (a, b) =>
  String(a ?? "").trim().toUpperCase() === String(b ?? "").trim().toUpperCase();

const resultOf = (row) => {
  if (row.absent) return { value: "absent", label: "Not found", tone: "neutral" };
  if (row.error) return { value: "invalid", label: "Invalid", tone: "danger" };
  if (row.current === undefined) return { value: "new", label: "Suggestion", tone: "info" };
  if (!String(row.current ?? "").trim()) return { value: "new", label: "New", tone: "info" };
  if (same(row.current, row.extracted)) return { value: "matches", label: "Matches", tone: "ok" };
  return { value: "differs", label: "Differs", tone: "warn" };
};

export default function OcrReviewTable({
  rows,
  onApply,
  onDiscard,
  sourceLabel,
  note = "Nothing is saved until you apply and then save the section.",
}) {
  const applicable = (row) => !row.absent && !row.error && !same(row.current, row.extracted);

  // New values are ticked by default; values that differ from what is
  // already saved, were repaired or carry a warning need an explicit tick.
  const [ticked, setTicked] = useState(() =>
    Object.fromEntries(
      rows.map((row) => [row.field, applicable(row) && resultOf(row).value === "new" && !row.warning && !row.repaired])
    )
  );

  const selected = rows.filter((row) => ticked[row.field] && applicable(row));

  if (rows.every((row) => row.absent)) {
    return (
      <div className="cp-block text-sm text-slate-600">
        No supported values were found in this document. Enter them by hand.
        {onDiscard && (
          <button type="button" className="ml-3 font-medium text-indigo-700 hover:underline" onClick={onDiscard}>
            Dismiss
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="cp-block overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2">
        <p className="text-sm font-medium text-slate-800">
          Values found in the document
          {sourceLabel && <span className="ml-2 text-xs font-normal text-slate-500">{sourceLabel}</span>}
        </p>
        <p className="text-xs text-slate-500">{note}</p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-max text-left text-sm">
          <caption className="sr-only">Values found in the document</caption>
          <thead>
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">Apply</th>
              <th scope="col" className="px-4 py-2 font-medium">Field</th>
              <th scope="col" className="px-4 py-2 font-medium">Extracted value</th>
              <th scope="col" className="px-4 py-2 font-medium">Current value</th>
              <th scope="col" className="px-4 py-2 font-medium">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => {
              const result = resultOf(row);
              const id = `ocr-apply-${row.field}`;
              return (
                <tr key={row.field}>
                  <td className="px-4 py-2">
                    <input
                      id={id}
                      type="checkbox"
                      className="h-4 w-4 p-0 accent-indigo-600"
                      checked={Boolean(ticked[row.field]) && applicable(row)}
                      disabled={!applicable(row)}
                      onChange={(event) => setTicked((current) => ({ ...current, [row.field]: event.target.checked }))}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <label htmlFor={id} className="font-medium text-slate-700">
                      {row.label}
                    </label>
                    {row.destination && <p className="text-xs text-slate-500">Goes to: {row.destination}</p>}
                  </td>
                  <td className="px-4 py-2">
                    {row.absent ? (
                      <span className="inline-block max-w-sm whitespace-normal text-[13px] italic text-slate-500">{row.absent}</span>
                    ) : (
                      <span className="inline-block max-w-sm whitespace-normal break-words font-mono text-[13px] text-slate-900">
                        {row.extractedLabel ?? row.extracted}
                      </span>
                    )}
                    {row.error && <p className="max-w-xs text-xs text-red-700">{row.error}</p>}
                    {(row.warning || row.repaired) && (
                      <p className="max-w-xs text-xs font-medium text-tone-warn-fg">{row.warning || REPAIRED_WARNING}</p>
                    )}
                  </td>
                  <td className="px-4 py-2 font-mono text-[13px] text-slate-600">{row.currentLabel || row.current || "—"}</td>
                  <td className="px-4 py-2">
                    <StatusBadge value={result.value} label={result.label} tone={result.tone} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3">
        {onDiscard && (
          <button type="button" className="btn-secondary" onClick={onDiscard}>
            Discard
          </button>
        )}
        <button
          type="button"
          className="btn-primary"
          disabled={selected.length === 0}
          onClick={() => onApply(Object.fromEntries(selected.map((row) => [row.field, row.extracted])))}
        >
          Apply {selected.length > 0 ? `${selected.length} value${selected.length === 1 ? "" : "s"}` : "selected"}
        </button>
      </div>
    </div>
  );
}
