import { ScanText } from "lucide-react";

import OcrReviewTable from "../../../../../components/form/OcrReviewTable";

const SOURCE_LABELS = {
  "pdf-text": "Read from the PDF's text",
  "pdf-ocr": "Scanned PDF, read with OCR",
  "image-ocr": "Read with OCR",
};

// Shows OCR progress, errors and the review table.
// ocr: the useOcr() object. rows: review rows, or null before reading.
export default function OcrPanel({ ocr, rows, onApply, onDiscard, note }) {
  if (ocr.status === "reading") {
    return (
      <div role="status" className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        <p className="flex items-center gap-2 font-medium">
          <ScanText size={16} aria-hidden="true" className="text-indigo-600" />
          Reading the document… {ocr.progress > 0 && <span className="font-mono">{ocr.progress}%</span>}
        </p>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${Math.max(ocr.progress, 5)}%` }} />
        </div>
      </div>
    );
  }

  if (ocr.status === "error") {
    return (
      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        {ocr.error}
      </p>
    );
  }

  if (ocr.status === "done" && rows) {
    return (
      <OcrReviewTable
        // Remount when a new read finishes so the ticks reset.
        key={ocr.text.length + rows.map((row) => row.extracted).join("|")}
        rows={rows}
        sourceLabel={SOURCE_LABELS[ocr.source]}
        onApply={onApply}
        onDiscard={onDiscard}
        note={note}
      />
    );
  }

  return null;
}
