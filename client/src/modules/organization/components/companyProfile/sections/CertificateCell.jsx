import { useRef } from "react";
import { Paperclip } from "lucide-react";

import DocumentButton from "./DocumentButton";
import { UPLOAD_ACCEPT, validateUploadFile } from "../../../../../components/form/uploadLimits";
import { shrinkDocumentImage } from "../../../../../utils/shrinkImage";

// Certificate column for the TAN and registration tables.
// A newly picked file stays local (row.file) until the section is saved.
export default function CertificateCell({ companyId, row, label, onPick, onClear, onError }) {
  const inputRef = useRef(null);

  const pick = async (event) => {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;
    const file = await shrinkDocumentImage(picked); // photos of documents: 2000 px
    const problem = validateUploadFile(file);
    if (problem) onError(problem);
    else onPick(file);
  };

  return (
    <div className="flex min-w-[150px] flex-col items-start gap-1">
      {row.file ? (
        <>
          <span className="max-w-[180px] truncate text-xs font-medium text-slate-700" title={row.file.name}>
            {row.file.name}
          </span>
          <button type="button" className="text-xs text-slate-500 hover:text-red-700" onClick={onClear}>
            Undo
          </button>
        </>
      ) : (
        row.document && <DocumentButton companyId={companyId} document={row.document} onError={onError} />
      )}

      {!row.file && (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-indigo-700"
          onClick={() => inputRef.current?.click()}
          aria-label={`${row.document ? "Replace" : "Upload"} certificate for ${label}`}
        >
          <Paperclip size={13} aria-hidden="true" />
          {row.document ? "Replace" : "Upload"}
        </button>
      )}

      <input ref={inputRef} type="file" className="sr-only" tabIndex={-1} accept={UPLOAD_ACCEPT} onChange={pick} />
    </div>
  );
}
