import { RotateCcw, ScanText } from "lucide-react";

import { OCR_ADVICE } from "../../utils/ocr";

// Shared by the Company profile OCR panel and the Create employee readers.
// ocr: the useOcr() object.

// One line of advice under an upload control that reads documents.
export function OcrAdvice({ className = "" }) {
  return <p className={`text-xs text-slate-500 ${className}`}>{OCR_ADVICE}</p>;
}

// While reading: a status line (getting the reader ready, or reading with %).
export function OcrReading({ ocr }) {
  const loading = ocr.phase === "loading";
  return (
    <div role="status" className="cp-block space-y-2 text-sm text-slate-700">
      <p className="flex items-center gap-2 font-medium">
        <ScanText size={16} aria-hidden="true" className="text-indigo-600" />
        {loading ? (
          "Getting the reader ready (the first time can take up to a minute)…"
        ) : (
          <>
            Reading the document… {ocr.progress > 0 && <span className="font-mono">{ocr.progress}%</span>}
          </>
        )}
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
        <div
          className={`h-full rounded-full bg-indigo-600 transition-all ${loading ? "animate-pulse" : ""}`}
          style={{ width: `${loading ? 15 : Math.max(ocr.progress, 5)}%` }}
        />
      </div>
    </div>
  );
}

// After a failure: the message, and the choice to try again or type the
// values by hand (onManual closes the reader).
export function OcrFailure({ ocr, onRetry, onManual }) {
  return (
    <div role="alert" className="space-y-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
      <p>{ocr.error}</p>
      {(onRetry || onManual) && (
        <div className="flex flex-wrap gap-2">
          {onRetry && ocr.errorKind !== "type" && (
            <button type="button" className="btn-secondary h-9" onClick={onRetry}>
              <RotateCcw size={15} aria-hidden="true" /> Try again
            </button>
          )}
          {onManual && (
            <button type="button" className="btn-secondary h-9" onClick={onManual}>
              Type the values by hand
            </button>
          )}
        </div>
      )}
    </div>
  );
}
