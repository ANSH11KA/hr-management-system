import { useRef, useState } from "react";
import { FileText, UploadCloud } from "lucide-react";

import {
  UPLOAD_ACCEPT,
  UPLOAD_LIMITS_TEXT,
  formatBytes,
  validateUploadFile,
} from "./uploadLimits";
import { shrinkDocumentImages } from "../../utils/shrinkImage";

// Dashed drop zone with a Browse/Replace button.
// value: a File, a stored-file descriptor { name, size, type, meta }, or an
// array of either when `multiple`. onChange receives File | File[].
// compact: 8px padding, 32px icon and button, one-line file details (dense
// forms such as Company Profile). preview: a node shown in place of the
// icon (e.g. the logo being replaced).

const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []);

const describe = (file) =>
  file.meta ||
  [formatBytes(file.size), file.type === "application/pdf" ? "PDF" : file.type?.replace("image/", "").toUpperCase()]
    .filter(Boolean)
    .join(" · ");

export default function FileDrop({
  id,
  value,
  onChange,
  onError,
  multiple = false,
  accept = UPLOAD_ACCEPT,
  mimeTypes,
  maxBytes,
  shrinkImages = true,
  limitsText = UPLOAD_LIMITS_TEXT,
  prompt,
  large = false,
  compact = false,
  preview,
  disabled = false,
  describedBy,
  invalid = false,
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  const files = asList(value);
  const hasFile = files.length > 0;

  // Photos of documents are made smaller (2000 px JPEG) before the size
  // check, so a large phone photo still fits; PDFs are never changed.
  const takeFiles = async (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const picked = multiple ? incoming : incoming.slice(0, 1);
    const candidates = shrinkImages ? await shrinkDocumentImages(picked) : picked;
    const limits = { ...(mimeTypes ? { mimeTypes } : {}), ...(maxBytes ? { maxBytes } : {}) };
    const check = (file) => validateUploadFile(file, limits);
    const problems = candidates.map(check).filter(Boolean);
    const good = candidates.filter((file) => !check(file));

    const message = problems.join(" ");
    setError(message);
    if (message) onError?.(message);

    if (good.length > 0) onChange?.(multiple ? good : good[0]);
  };

  const onDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) takeFiles(event.dataTransfer.files);
  };

  const errorId = id ? `${id}-drop-error` : undefined;

  return (
    <div>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex items-center rounded-xl border-2 border-dashed transition ${
          large
            ? "flex-col flex-wrap justify-center gap-4 px-6 py-6 text-center"
            : compact
              ? "gap-3 p-2"
              : "flex-wrap gap-4 px-4 py-3"
        } ${
          dragging
            ? "border-indigo-400 bg-indigo-50"
            : invalid || error
              ? "border-red-300 bg-red-50/40"
              : "border-slate-300 bg-slate-50"
        } ${disabled ? "opacity-60" : ""}`}
      >
        {preview || (
          <span
            aria-hidden="true"
            className={`flex shrink-0 items-center justify-center rounded-lg bg-white text-indigo-600 ring-1 ring-slate-200 ${
              large ? "h-12 w-12" : compact ? "h-8 w-8" : "h-10 w-10"
            }`}
          >
            {hasFile ? <FileText size={compact ? 16 : 20} /> : <UploadCloud size={large ? 24 : compact ? 16 : 20} />}
          </span>
        )}

        <div className={`min-w-0 ${large ? "" : "flex-1"}`}>
          {hasFile ? (
            <ul>
              {files.map((file, index) => (
                <li key={`${file.name}-${index}`} className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-800" title={compact ? file.name : undefined}>
                    {file.name}
                  </p>
                  <p className={`text-xs text-slate-500 ${compact ? "truncate" : ""}`}>{describe(file)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <p className={`text-sm font-medium text-slate-700 ${compact ? "truncate" : ""}`}>
                {prompt || (multiple ? "Drop files here" : "Drop a file here")}
              </p>
              <p className={`text-xs text-slate-500 ${compact ? "truncate" : ""}`}>{limitsText}</p>
            </>
          )}
        </div>

        <button
          type="button"
          className={`btn-secondary ${compact ? "btn-compact h-8 shrink-0 px-3" : ""}`}
          disabled={disabled}
          aria-describedby={[describedBy, error ? errorId : null].filter(Boolean).join(" ") || undefined}
          onClick={() => inputRef.current?.click()}
        >
          {hasFile && !multiple ? "Replace" : "Browse"}
        </button>

        <input
          ref={inputRef}
          id={id}
          type="file"
          className="sr-only"
          tabIndex={-1}
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          aria-invalid={invalid || Boolean(error) || undefined}
          onChange={(event) => {
            takeFiles(event.target.files);
            // Allow picking the same file again after a rejection.
            event.target.value = "";
          }}
        />
      </div>

      {error && (
        <p id={errorId} role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
