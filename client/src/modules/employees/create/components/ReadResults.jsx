import { CheckCircle2, PenLine, TriangleAlert } from "lucide-react";

import { SOURCE_LABEL, summary } from "../autoVerify";
import { focusField } from "../sections/focusField";

const STATUS = {
  verified: { Icon: CheckCircle2, className: "text-emerald-700", text: "Filled and verified" },
  check: { Icon: TriangleAlert, className: "text-amber-700", text: "Check" },
  kept: { Icon: PenLine, className: "text-slate-600", text: "Your value kept" },
};

// What the documents said, one row per detail (autoVerify.evaluate):
// "N details read · M filled and verified", "K need your check", and
// "Choose value" where documents disagree. No Apply: verified values are
// already in the form.
export default function ReadResults({ rows, onChoose }) {
  if (!rows.length) return null;
  const counts = summary(rows);

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm">
        <span className="font-medium text-slate-800">
          {counts.read} {counts.read === 1 ? "detail" : "details"} read · {counts.verified} filled and verified
        </span>
        {counts.check > 0 && (
          <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-800">
            <TriangleAlert size={12} aria-hidden="true" /> {counts.check} need your check
          </span>
        )}
      </div>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Details read from the documents</caption>
        <thead className="text-xs text-slate-500">
          <tr>
            <th scope="col" className="px-3 py-1.5 font-medium">Detail</th>
            <th scope="col" className="px-3 py-1.5 font-medium">Read</th>
            <th scope="col" className="px-3 py-1.5 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => {
            const status = STATUS[row.status];
            return (
              <tr key={row.key} className="align-top">
                <th scope="row" className="px-3 py-2 font-medium text-slate-700">
                  <button type="button" className="text-left hover:underline" onClick={() => focusField(row.paths[0])}>
                    {row.label}
                  </button>
                </th>
                <td className="px-3 py-2 text-slate-800">
                  <ul className="space-y-0.5">
                    {row.sources.map((s) => (
                      <li key={s.source} className="break-words">
                        <span className="font-mono">{row.display(s.value)}</span>
                        <span className="ml-1.5 text-xs text-slate-500">{SOURCE_LABEL[s.source]}</span>
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="px-3 py-2">
                  <span className={`inline-flex items-center gap-1 text-xs font-semibold ${status.className}`}>
                    <status.Icon size={13} aria-hidden="true" />
                    {row.status === "verified" ? `Verified · ${row.source}` : status.text}
                  </span>
                  {row.reason && <p className="mt-0.5 text-xs text-slate-600">{row.reason}</p>}
                  {row.status === "check" && row.options?.length > 1 && (
                    <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label={`Choose the value for ${row.label}`}>
                      {row.options.map((option) => (
                        <button key={option.source} type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => onChoose(row.key, option.source)}>
                          Choose {SOURCE_LABEL[option.source]}
                        </button>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
