import { useEffect, useRef, useState } from "react";
import { Paperclip, Trash2, Upload } from "lucide-react";

import api, { errMsg } from "../../api";
import { shrinkDocumentImage } from "../../utils/shrinkImage";

const sizeLabel = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

// A report's files. The list comes from GET /reports/:id (the list views
// don't carry it). canAdd: the owner, until the report is decided;
// canRemove: the owner, while it is editable (own files only).
export default function DarAttachments({ reportId, canAdd, canRemove, userId }) {
  const [files, setFiles] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const input = useRef(null);

  useEffect(() => {
    let ignore = false;
    api
      .get(`/reports/${reportId}`)
      .then((response) => {
        if (!ignore) setFiles(response.data?.report?.attachments || []);
      })
      .catch((err) => {
        if (!ignore) setError(errMsg(err));
      });
    return () => {
      ignore = true;
    };
  }, [reportId, reload]);

  const upload = async (event) => {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;
    const file = await shrinkDocumentImage(picked); // photos: 2000 px; PDFs unchanged
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      await api.post(`/reports/${reportId}/attachments`, form);
      setReload((n) => n + 1);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const open = async (file) => {
    try {
      const { data } = await api.get(`/reports/${reportId}/attachments/${file._id}`, { responseType: "blob" });
      const href = URL.createObjectURL(data);
      window.open(href, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(href), 60000);
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const remove = async (file) => {
    if (!window.confirm(`Remove ${file.originalName}?`)) return;
    try {
      await api.delete(`/reports/${reportId}/attachments/${file._id}`);
      setReload((n) => n + 1);
    } catch (err) {
      setError(errMsg(err));
    }
  };

  if (files === null && !error) return null;
  if (!files?.length && !canAdd) return null;

  return (
    <section className="rounded-xl border border-slate-200 p-3" aria-label="Files">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
          <Paperclip size={13} /> Files
        </p>
        {canAdd && (
          <>
            <input ref={input} type="file" className="hidden" onChange={upload} aria-label="Add a file" />
            <button type="button" onClick={() => input.current?.click()} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60">
              <Upload size={12} /> {busy ? "Uploading…" : "Add file"}
            </button>
          </>
        )}
      </div>
      <ul className="mt-2 space-y-1">
        {(files || []).map((file) => (
          <li key={file._id} className="flex items-center justify-between gap-2 text-sm">
            <button type="button" onClick={() => open(file)} className="truncate text-left text-indigo-700 hover:underline">
              {file.originalName}
            </button>
            <span className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
              {sizeLabel(file.size || 0)}
              {canRemove && String(file.uploadedBy?._id || file.uploadedBy) === userId && (
                <button type="button" onClick={() => remove(file)} aria-label={`Remove ${file.originalName}`} className="rounded p-1 text-rose-500 hover:bg-rose-50">
                  <Trash2 size={13} />
                </button>
              )}
            </span>
          </li>
        ))}
        {files?.length === 0 && <li className="text-xs text-slate-400">No files.</li>}
      </ul>
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </section>
  );
}
