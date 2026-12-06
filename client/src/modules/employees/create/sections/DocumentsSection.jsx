import { Trash2 } from "lucide-react";

import FileDrop from "../../../../components/form/FileDrop";
import { IMAGE_ACCEPT, IMAGE_MIME_TYPES, formatBytes } from "../../../../components/form/uploadLimits";
import { DOCUMENT_TYPES } from "../formModel";
import { SectionCard, StillNeeded } from "./SectionCard";

const MAX_DOCUMENTS = 10;

// 7 Joining documents (optional). Files stay in this browser tab until the
// employee is created: drafts don't keep them.
export default function DocumentsSection({ files, setFiles, photo, setPhoto, check }) {
  const add = (picked) => {
    const list = (Array.isArray(picked) ? picked : [picked]).filter(Boolean);
    setFiles((current) => [...current, ...list.map((file) => ({ file, type: "" }))].slice(0, MAX_DOCUMENTS));
  };

  return (
    <div className="space-y-4">
      <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        Files aren't saved with the draft. Attach them just before creating the employee. Store only a masked Aadhaar card (first 8 digits hidden).
      </p>

      <SectionCard title="Profile photo">
        <FileDrop
          id="profile-photo"
          value={photo}
          onChange={(file) => setPhoto(Array.isArray(file) ? file[0] : file)}
          accept={IMAGE_ACCEPT}
          mimeTypes={IMAGE_MIME_TYPES}
          limitsText="JPG, PNG or WEBP · up to 5 MB"
          prompt="Drop a photo"
          compact
        />
        {photo && (
          <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => setPhoto(null)}>
            Remove photo
          </button>
        )}
      </SectionCard>

      <SectionCard title="Documents" description={`Up to ${MAX_DOCUMENTS} files. Choose a type for each.`}>
        {files.length < MAX_DOCUMENTS && <FileDrop id="joining-documents" value={null} onChange={add} multiple prompt="Drop documents" compact />}
        {files.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {files.map((entry, index) => (
              <li key={`${entry.file.name}-${index}`} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate text-slate-800" title={entry.file.name}>
                  {entry.file.name}
                  <span className="ml-2 text-xs text-slate-500">{formatBytes(entry.file.size)}</span>
                </span>
                <label className="sr-only" htmlFor={`document-type-${index}`}>
                  Type of {entry.file.name}
                </label>
                <select
                  id={`document-type-${index}`}
                  value={entry.type}
                  onChange={(event) => setFiles((current) => current.map((item, i) => (i === index ? { ...item, type: event.target.value } : item)))}
                  className={`w-56 max-w-full rounded-lg border px-2 py-1.5 text-sm ${entry.type ? "border-slate-300" : "border-amber-400"}`}
                >
                  <option value="">Choose a type</option>
                  {DOCUMENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"
                  aria-label={`Remove ${entry.file.name}`}
                  onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <StillNeeded check={check} />
    </div>
  );
}
