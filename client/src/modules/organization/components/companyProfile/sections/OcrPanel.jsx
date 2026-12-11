import { useState } from "react";

import OcrReviewTable from "../../../../../components/form/OcrReviewTable";
import { OcrFailure, OcrReading } from "../../../../../components/form/OcrStatus";
import { useAuth } from "../../../../../hooks/useAuth";
import { can } from "../../../../../utils/access";

const SOURCE_LABELS = {
  "pdf-text": "Read from the PDF's text",
  "pdf-ocr": "Scanned PDF, read with OCR",
  "image-ocr": "Read with OCR",
};

// For the debug view: where the text came from.
const SOURCE_DETAIL = {
  "pdf-text": "PDF text layer",
  "pdf-ocr": "Tesseract (scanned PDF pages rendered at 300 DPI)",
  "image-ocr": "Tesseract (image)",
};

const formatDuration = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);

// Company profile managers only: the raw text the values were read from, to see why a value was
// missed or misread.
function ExtractedText({ ocr }) {
  const [open, setOpen] = useState(false);
  const meta = ocr.meta || {};
  const pages =
    meta.totalPages > meta.pages ? `${meta.pages} of ${meta.totalPages} pages read` : `${meta.pages ?? "?"} page${meta.pages === 1 ? "" : "s"}`;

  return (
    <div className="text-sm">
      <button
        type="button"
        aria-expanded={open}
        className="font-medium text-indigo-700 hover:underline"
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Hide extracted text" : "Show extracted text"}
      </button>
      {open && (
        <div className="cp-block mt-2 space-y-2 p-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-slate-600">
            <dt className="font-medium">Source</dt>
            <dd>{SOURCE_DETAIL[ocr.source] || ocr.source || "—"}</dd>
            <dt className="font-medium">Pages</dt>
            <dd>
              {pages}
              {meta.ocrPages > 0 && ocr.source === "pdf-ocr" ? ` (${meta.ocrPages} with OCR)` : ""}
            </dd>
            <dt className="font-medium">Time</dt>
            <dd>{meta.durationMs != null ? formatDuration(meta.durationMs) : "—"}</dd>
            <dt className="font-medium">Characters</dt>
            <dd>{ocr.text.length.toLocaleString("en-IN")}</dd>
          </dl>
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-white p-2 font-mono text-xs text-slate-800">
            {ocr.text || "(no text)"}
          </pre>
        </div>
      )}
    </div>
  );
}

// Shows OCR progress, errors and the review table.
// ocr: the useOcr() object. rows: review rows, or null before reading.
// onRetry: reads the same file again (shown after a failure).
export default function OcrPanel({ ocr, rows, onApply, onDiscard, onRetry, note }) {
  const { user } = useAuth();
  // The extracted text, for whoever manages company profiles.
  const isHr = can(user, "organization.company.manage");

  if (ocr.status === "reading") return <OcrReading ocr={ocr} />;

  if (ocr.status === "error") return <OcrFailure ocr={ocr} onRetry={onRetry} onManual={onDiscard} />;

  if (ocr.status === "done" && rows) {
    return (
      <div className="space-y-2">
        <OcrReviewTable
          // Remount when a new read finishes so the ticks reset.
          key={ocr.text.length + rows.map((row) => row.extracted).join("|")}
          rows={rows}
          sourceLabel={SOURCE_LABELS[ocr.source]}
          onApply={onApply}
          onDiscard={onDiscard}
          note={note}
        />
        {isHr && <ExtractedText ocr={ocr} />}
      </div>
    );
  }

  return null;
}
