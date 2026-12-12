import { useState } from "react";
import { FileCheck2, ScanText, TriangleAlert } from "lucide-react";

import FileDrop from "../form/FileDrop";
import { OcrFailure, OcrReading } from "../form/OcrStatus";
import useOcr from "../../hooks/useOcr";
import { extractCertificateFields } from "../../modules/employees/ocr/certificateExtract";
import { levelNote, nameCheck, suggestionsFrom } from "./certificateSuggestions";

// One education entry's certificate: choose the file (attached to the
// entry and uploaded on save), read it in the browser, and suggest values.
// Nothing is filled until HR presses Fill; doubtful values start
// unticked; a different name on the certificate is warned about.
//   storedName  the name of the certificate already on file (HR edit)
//   fields      the tab's fields ([key, label]); only those are suggested
export default function CertificateReader({ id, file, storedName = "", onFile, entry, employeeName, onFill, fields = null }) {
  const ocr = useOcr();
  const [step, setStep] = useState("idle"); // idle | reading | review | error | filled
  const [rows, setRows] = useState([]);
  const [name, setName] = useState({ tone: "", text: "" });
  const [filled, setFilled] = useState(0);
  const [marksType, setMarksType] = useState("");
  const [levelText, setLevelText] = useState("");

  const read = async (next) => {
    setStep("reading");
    const text = await ocr.run(next);
    if (text === null) {
      setStep("error");
      return;
    }
    const result = extractCertificateFields(text);
    setRows(suggestionsFrom(result, entry, fields));
    setLevelText(fields ? levelNote(result, entry?.level) : "");
    setMarksType(fields && !fields.some(([k]) => k === "marks") ? "" : result.marksType || "");
    setName(nameCheck(result, employeeName));
    setStep("review");
  };

  const choose = (picked) => {
    const next = Array.isArray(picked) ? picked[0] : picked;
    onFile(next || null);
    setRows([]);
    setName({ tone: "", text: "" });
    setLevelText("");
    if (next) read(next);
    else {
      ocr.reset();
      setStep("idle");
    }
  };

  const fill = () => {
    const values = Object.fromEntries(rows.filter((r) => r.ticked).map((r) => [r.key, r.value]));
    if ("marks" in values && marksType) values.marksType = marksType;
    onFill(values);
    setFilled(Object.keys(values).filter((k) => k !== "marksType").length);
    setStep("filled");
  };

  const ticked = rows.filter((r) => r.ticked).length;

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-slate-800">
        <ScanText size={16} aria-hidden="true" /> Certificate
        <span className="text-xs font-normal text-slate-500">Read in your browser to suggest the details; the file is attached to this qualification.</span>
      </div>
      {storedName && !file && (
        <p className="flex items-center gap-1.5 text-xs text-slate-600">
          <FileCheck2 size={14} aria-hidden="true" className="text-emerald-700" /> On file: {storedName}
        </p>
      )}
      <FileDrop id={id} value={file} onChange={choose} prompt={storedName ? "Drop a new certificate to replace it" : "Drop the certificate or marksheet (PDF or image)"} compact />

      {step === "reading" && <OcrReading ocr={ocr} />}
      {step === "error" && <OcrFailure ocr={ocr} onRetry={() => file && read(file)} onManual={() => setStep("idle")} />}

      {(step === "review" || step === "filled") && name.text && (
        <p role={name.tone === "warn" ? "alert" : "status"} className={`flex items-start gap-1.5 rounded-md px-2 py-1.5 text-xs ${name.tone === "warn" ? "bg-amber-50 text-amber-900" : "text-slate-600"}`}>
          {name.tone === "warn" && <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
          {name.text}
        </p>
      )}

      {(step === "review" || step === "filled") && levelText && (
        <p role="status" className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          {levelText}
        </p>
      )}

      {step === "review" && (
        rows.length ? (
          <fieldset className="space-y-1.5">
            <legend className="text-xs text-slate-600">Suggested from the certificate. Tick what is right, then fill. Values that were guessed start unticked.</legend>
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
              {rows.map((row, i) => (
                <li key={row.key} className="flex items-start gap-2 px-2 py-1.5 text-sm">
                  <input
                    id={`${id}-s-${row.key}`}
                    type="checkbox"
                    className="mt-1 h-4 w-4 rounded border-slate-300"
                    checked={row.ticked}
                    onChange={(event) => setRows(rows.map((r, j) => (j === i ? { ...r, ticked: event.target.checked } : r)))}
                  />
                  <label htmlFor={`${id}-s-${row.key}`} className="min-w-0 flex-1">
                    <span className="block text-xs text-slate-500">
                      {row.label}
                      {!row.sure && <span className="ml-1.5 rounded bg-amber-50 px-1 text-[11px] font-semibold text-amber-800">Check</span>}
                    </span>
                    <span className="block break-words font-medium text-slate-900">{row.value}</span>
                    {row.replaces && <span className="block text-xs text-slate-500">Replaces “{row.replaces}”</span>}
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={!ticked} onClick={fill}>
                Fill {ticked} ticked {ticked === 1 ? "value" : "values"}
              </button>
              <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setStep("idle")}>
                Don't fill
              </button>
            </div>
          </fieldset>
        ) : (
          <p role="status" className="text-xs text-slate-600">Nothing could be read with confidence. Type the details below.</p>
        )
      )}
      {step === "filled" && (
        <p role="status" className="text-xs text-emerald-800">
          Filled {filled} {filled === 1 ? "value" : "values"}. Check them below.
        </p>
      )}
    </div>
  );
}
