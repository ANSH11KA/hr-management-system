import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FileText, ScanText, Search, Trash2, X } from "lucide-react";

import { useAuth } from "../../../../../hooks/useAuth";
import useOcr from "../../../../../hooks/useOcr";

import ChipFilter from "../../../../../components/form/ChipFilter";
import DataTable from "../../../../../components/form/DataTable";
import FileDrop from "../../../../../components/form/FileDrop";
import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import { formatBytes } from "../../../../../components/form/uploadLimits";
import StatusBadge from "../../../../../components/shared/StatusBadge";
import Alert from "../../../../../components/shared/Alert";
import { errMsg } from "../../../../../api";
import DocumentButton from "./DocumentButton";
import OcrPanel from "./OcrPanel";
import { OcrAdvice } from "../../../../../components/form/OcrStatus";
import useSectionBridge from "../../../hooks/useSectionBridge";
import {
  deleteCompanyDocument,
  listCompanyDocuments,
  reviewCompanyDocument,
  serverFieldErrors,
  updateCompanyDocument,
  uploadLibraryDocument,
} from "../../../services/companyProfileService";
import { getCompany } from "../../../services/organizationService";
import { DOCUMENT_CATEGORIES, DOCUMENT_STATUSES, labelOf } from "../../../config/companyOptions";
import { extractDocumentFields } from "../../../utils/companyDocumentOcr.js";
import { validateGstin, validatePan, validateTan } from "../../../utils/companyValidators.js";

// 08 Documents (spec §4/08): the single file store. Uploads, metadata,
// verify/reject and deleting files nothing uses. Each action saves at once.

const CATEGORY_OPTIONS = [...DOCUMENT_CATEGORIES, { value: "logo", label: "Logo" }];

const STATUS_BADGE = {
  pending: { label: "Pending", tone: "warn" },
  verified: { label: "Verified", tone: "ok" },
  rejected: { label: "Rejected", tone: "danger" },
  expiring: { label: "Expiring", tone: "warn" },
  expired: { label: "Expired", tone: "danger" },
};

const formatDate = (value) => {
  if (!value) return "—";
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
};

const formatDateTime = (value) =>
  value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value)) : "";

const newKey = () => crypto.randomUUID();

const toQueued = (file, category = "other") => ({ key: newKey(), file, category, number: "", issuedOn: "", expiresOn: "" });

// Values read from a queued file, as OcrReviewTable rows. Only fields that
// were found are listed; numbers with a known format are validated.
const NUMBER_CHECKS = { gst_certificate: validateGstin, pan_card: (value) => validatePan(value), tan_certificate: validateTan };

const documentOcrRows = (fields, item) => {
  const rows = [];
  if (fields.category) {
    rows.push({
      field: "category",
      label: "Category",
      extracted: fields.category,
      extractedLabel: labelOf(DOCUMENT_CATEGORIES, fields.category),
      current: item.category === "other" ? "" : item.category,
      currentLabel: item.category === "other" ? "" : labelOf(DOCUMENT_CATEGORIES, item.category),
    });
  }
  if (fields.number) {
    const check = NUMBER_CHECKS[fields.category || item.category];
    const result = check ? check(fields.number) : { ok: true };
    rows.push({ field: "number", label: "Number", extracted: fields.number, current: item.number, error: result.ok ? undefined : result.error, repaired: fields.numberRepaired });
  }
  if (fields.issuedOn) {
    rows.push({ field: "issuedOn", label: "Issued", extracted: fields.issuedOn, extractedLabel: formatDate(fields.issuedOn), current: item.issuedOn, currentLabel: item.issuedOn && formatDate(item.issuedOn) });
  }
  if (fields.expiresOn) {
    rows.push({ field: "expiresOn", label: "Expires", extracted: fields.expiresOn, extractedLabel: formatDate(fields.expiresOn), current: item.expiresOn, currentLabel: item.expiresOn && formatDate(item.expiresOn) });
  }
  return rows;
};

const matchesStatus = (filter, document) => {
  if (filter === "all") return true;
  if (filter === "not_linked") return document.notLinked;
  return document.displayStatus === filter;
};

export default function DocumentsSection({ company, setDirty, registerActions, onCompanyChange }) {
  const [documents, setDocuments] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [queue, setQueue] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [editErrors, setEditErrors] = useState({});
  const ocr = useOcr();
  // Queue item being read, and its review rows.
  const [ocrTarget, setOcrTarget] = useState(null);
  const [ocrRows, setOcrRows] = useState(null);
  const { user } = useAuth();
  // ?category=moa (from Basic info's supporting documents): new uploads
  // start in that category.
  const [searchParams] = useSearchParams();
  const presetCategory = DOCUMENT_CATEGORIES.some((item) => item.value === searchParams.get("category"))
    ? searchParams.get("category")
    : "other";
  const me = String(user?.id || user?._id || "");
  // The uploader cannot verify or reject their own document.
  const uploadedByMe = (document) => Boolean(me) && String(document.uploadedBy?._id || document.uploadedBy || "") === me;

  const reload = () =>
    listCompanyDocuments(company._id)
      .then(setDocuments)
      .catch((error) => setLoadError(errMsg(error)));

  useEffect(() => {
    let ignore = false;
    listCompanyDocuments(company._id)
      .then((items) => !ignore && setDocuments(items))
      .catch((error) => !ignore && setLoadError(errMsg(error)));
    return () => {
      ignore = true;
    };
  }, [company._id]);

  // Files waiting to upload, or an open edit, count as unsaved changes.
  const dirty = queue.length > 0 || Boolean(editing);

  const clearPending = () => {
    closeOcr();
    setQueue([]);
    setEditing(null);
    setEditErrors({});
  };

  const uploadQueue = async () => {
    if (!queue.length) return null;
    setUploading(true);
    setNotice(null);
    const failed = [];
    let uploaded = 0;
    for (const item of queue) {
      try {
        await uploadLibraryDocument(company._id, item.file, item);
        uploaded += 1;
      } catch (error) {
        failed.push({ ...item, error: errMsg(error) });
      }
    }
    setQueue(failed);
    setUploading(false);
    await reload();
    if (uploaded) getCompany(company._id).then(onCompanyChange).catch(() => {});
    if (failed.length) {
      setNotice({ type: "error", text: `${failed.length} file${failed.length === 1 ? "" : "s"} could not be uploaded. See below.` });
    } else {
      setNotice({ type: "success", text: `${uploaded} file${uploaded === 1 ? "" : "s"} uploaded.` });
    }
    return null;
  };

  const saveEdit = async () => {
    if (!editing) return null;
    setEditErrors({});
    try {
      const result = await updateCompanyDocument(company._id, editing._id, {
        category: editing.category,
        number: editing.number,
        issuedOn: editing.issuedOn,
        expiresOn: editing.expiresOn,
      });
      setEditing(null);
      onCompanyChange(result.company);
      setNotice({ type: "success", text: result.message });
      await reload();
      return result.company;
    } catch (error) {
      setEditErrors(serverFieldErrors(error) || {});
      throw error;
    }
  };

  useSectionBridge({
    dirty,
    save: async () => {
      await uploadQueue();
      return saveEdit();
    },
    cancel: clearPending,
    setDirty,
    registerActions,
  });

  const act = async (document, action) => {
    setNotice(null);
    let result;
    try {
      if (action === "delete") {
        if (!window.confirm(`Delete ${document.file.originalName}? This cannot be undone.`)) return;
        setBusyId(document._id);
        result = await deleteCompanyDocument(company._id, document._id);
      } else {
        let note = "";
        if (action === "rejected") {
          note = window.prompt("Why is this document rejected?", "");
          if (note === null) return;
          if (!note.trim()) {
            setNotice({ type: "error", text: "Give a reason to reject the document." });
            return;
          }
        }
        setBusyId(document._id);
        result = await reviewCompanyDocument(company._id, document._id, { status: action, note });
      }
      onCompanyChange(result.company);
      setNotice({ type: "success", text: result.message });
      await reload();
    } catch (error) {
      setNotice({ type: "error", text: errMsg(error) });
    } finally {
      setBusyId(null);
    }
  };

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (documents || []).filter(
      (document) =>
        matchesStatus(status, document) &&
        (!needle ||
          [document.file?.originalName, document.number, labelOf(CATEGORY_OPTIONS, document.category)]
            .filter(Boolean)
            .some((value) => value.toLowerCase().includes(needle)))
    );
  }, [documents, query, status]);

  const counts = useMemo(() => {
    const result = { all: documents?.length || 0 };
    for (const document of documents || []) {
      result[document.displayStatus] = (result[document.displayStatus] || 0) + 1;
      if (document.notLinked) result.not_linked = (result.not_linked || 0) + 1;
    }
    return result;
  }, [documents]);

  const columns = [
    {
      key: "document",
      header: "Document",
      render: (document) => (
        <div className="flex max-w-[280px] items-start gap-3">
          <FileText size={18} className="shrink-0 text-slate-400" aria-hidden="true" />
          <div className="min-w-0">
            <DocumentButton
              companyId={company._id}
              document={document}
              label={document.file?.originalName || "Document"}
              className="max-w-full truncate"
              onError={(text) => setNotice({ type: "error", text })}
            />
            <p className="text-xs text-slate-500">
              {[document.file?.mimeType === "application/pdf" ? "PDF" : "Image", formatBytes(document.file?.size), formatDateTime(document.createdAt)]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {document.notLinked && (
              <span className="mt-1 inline-block">
                <StatusBadge value="not_linked" label="Not linked" tone="neutral" />
              </span>
            )}
          </div>
        </div>
      ),
    },
    { key: "category", header: "Category", render: (document) => labelOf(CATEGORY_OPTIONS, document.category) || "—" },
    { key: "number", header: "Number", mono: true, render: (document) => document.number || "—" },
    { key: "issuedOn", header: "Issued", render: (document) => formatDate(document.issuedOn) },
    { key: "expiresOn", header: "Expires", render: (document) => formatDate(document.expiresOn) },
    {
      key: "status",
      header: "Status",
      render: (document) => {
        const badge = STATUS_BADGE[document.displayStatus] || STATUS_BADGE.pending;
        return (
          <span title={document.reviewNote || undefined}>
            <StatusBadge value={document.displayStatus} label={badge.label} tone={badge.tone} />
          </span>
        );
      },
    },
    { key: "uploadedBy", header: "Uploaded by", render: (document) => document.uploadedBy?.name || "—" },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      render: (document) => {
        const busy = busyId === document._id;
        const ownUpload = uploadedByMe(document);
        return (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="btn-secondary h-8 px-3 text-xs"
              disabled={busy}
              onClick={() => {
                setEditErrors({});
                setEditing({ ...document });
              }}
            >
              Edit
            </button>
            {ownUpload && document.status === "pending" && (
              <span className="self-center text-xs text-slate-400" title="You uploaded this document, so someone else has to verify or reject it.">
                Awaiting another reviewer
              </span>
            )}
            {!ownUpload && document.status !== "verified" && (
              <button type="button" className="btn-secondary h-8 px-3 text-xs" disabled={busy} onClick={() => act(document, "verified")}>
                Verify
              </button>
            )}
            {!ownUpload && document.status !== "rejected" && (
              <button type="button" className="btn-secondary h-8 px-3 text-xs" disabled={busy} onClick={() => act(document, "rejected")}>
                Reject
              </button>
            )}
            {document.linked === false && (
              <button
                type="button"
                aria-label={`Delete ${document.file?.originalName}`}
                title="Delete"
                className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                disabled={busy}
                onClick={() => act(document, "delete")}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      },
    },
  ];

  const updateQueued = (key, patch) => setQueue((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const closeOcr = () => {
    ocr.reset();
    setOcrTarget(null);
    setOcrRows(null);
  };

  // Reads one queued file. Suggestions only fill that file's fields after Apply.
  const readQueued = async (item) => {
    setOcrTarget(item.key);
    setOcrRows(null);
    const text = await ocr.run(item.file);
    if (text === null) return;
    setOcrRows(documentOcrRows(extractDocumentFields(text), item));
  };

  const addFiles = (files) => {
    const items = files.map((file) => toQueued(file, presetCategory));
    setQueue((current) => [...current, ...items]);
    // One file at a time is read straight away; with several, pick one.
    if (items.length === 1 && ocr.status !== "reading") readQueued(items[0]);
  };

  const removeQueued = (key) => {
    if (key === ocrTarget) closeOcr();
    setQueue((current) => current.filter((entry) => entry.key !== key));
  };

  if (loadError) return <Alert msg={{ type: "error", text: loadError }} />;

  return (
    <div className="space-y-6">
      <Alert msg={notice} />

      <section aria-labelledby="documents-upload" className="card space-y-4 p-6">
        <h3 id="documents-upload" className="cp-heading">
          Upload documents
        </h3>
        {presetCategory !== "other" && (
          <p className="text-sm text-slate-600">
            Files you add now are filed as <strong>{labelOf(DOCUMENT_CATEGORIES, presetCategory)}</strong>. You can change
            the category of each file before uploading.
          </p>
        )}
        <FileDrop
          id="documents-drop"
          compact
          multiple
          value={[]}
          prompt="Drop documents here"
          onChange={addFiles}
          onError={(text) => setNotice({ type: "error", text })}
        />
        <OcrAdvice />

        {queue.length > 0 && (
          <div className="space-y-3">
            {queue.map((item) => (
              <div key={item.key} className="rounded-lg border border-slate-200 p-4">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <p className="min-w-0 truncate text-sm font-medium text-slate-800">
                    {item.file.name} <span className="font-normal text-slate-500">· {formatBytes(item.file.size)}</span>
                  </p>
                  <button
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100"
                    onClick={() => removeQueued(item.key)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
                {item.error && <p className="mb-2 text-xs text-red-700">{item.error}</p>}
                {ocrTarget === item.key ? (
                  <div className="mb-4">
                    <OcrPanel
                      ocr={ocr}
                      rows={ocrRows}
                      note="Nothing is uploaded until you apply and then upload the file."
                      onApply={(values) => {
                        updateQueued(item.key, values);
                        closeOcr();
                      }}
                      onDiscard={closeOcr}
                      onRetry={() => readQueued(item)}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-indigo-700 hover:underline disabled:opacity-50"
                    disabled={ocr.status === "reading" || uploading}
                    onClick={() => readQueued(item)}
                  >
                    <ScanText size={15} aria-hidden="true" /> Read details from the document
                  </button>
                )}
                <FieldGrid>
                  <FormField
                    id={`${item.key}-category`}
                    field={{ name: "category", label: "Category", kind: "select", required: true, options: DOCUMENT_CATEGORIES }}
                    value={item.category}
                    onChange={(name, value) => updateQueued(item.key, { category: value })}
                  />
                  <FormField
                    id={`${item.key}-number`}
                    field={{ name: "number", label: "Number", rule: "docNumber", mono: true, maxLength: 60 }}
                    value={item.number}
                    onChange={(name, value) => updateQueued(item.key, { number: value.toUpperCase() })}
                  />
                  <FormField
                    id={`${item.key}-issued`}
                    field={{ name: "issuedOn", label: "Issued", kind: "date" }}
                    value={item.issuedOn}
                    onChange={(name, value) => updateQueued(item.key, { issuedOn: value })}
                  />
                  <FormField
                    id={`${item.key}-expires`}
                    field={{ name: "expiresOn", label: "Expires", kind: "date" }}
                    value={item.expiresOn}
                    onChange={(name, value) => updateQueued(item.key, { expiresOn: value })}
                  />
                </FieldGrid>
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-secondary h-10"
                disabled={uploading}
                onClick={() => {
                  closeOcr();
                  setQueue([]);
                }}
              >
                Clear
              </button>
              <button type="button" className="btn-primary h-10" disabled={uploading} onClick={uploadQueue}>
                {uploading ? "Uploading…" : `Upload ${queue.length} file${queue.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        )}
      </section>

      {editing && (
        <section aria-labelledby="document-edit" className="card space-y-4 p-6">
          <div className="flex items-center justify-between gap-3">
            <h3 id="document-edit" className="min-w-0 truncate cp-heading">
              Edit {editing.file?.originalName}
            </h3>
          </div>
          <FieldGrid>
            <FormField
              field={{
                name: "category",
                label: "Category",
                kind: "select",
                required: true,
                readOnly: editing.category === "logo",
                options: editing.category === "logo" ? CATEGORY_OPTIONS : DOCUMENT_CATEGORIES,
              }}
              value={editing.category}
              error={editErrors.category}
              onChange={(name, value) => setEditing((current) => ({ ...current, category: value }))}
            />
            <FormField
              field={{ name: "number", label: "Number", rule: "docNumber", mono: true, maxLength: 60 }}
              value={editing.number}
              error={editErrors.number}
              onChange={(name, value) => setEditing((current) => ({ ...current, number: value.toUpperCase() }))}
            />
            <FormField
              field={{ name: "issuedOn", label: "Issued", kind: "date" }}
              value={editing.issuedOn}
              error={editErrors.issuedOn}
              onChange={(name, value) => setEditing((current) => ({ ...current, issuedOn: value }))}
            />
            <FormField
              field={{ name: "expiresOn", label: "Expires", kind: "date" }}
              value={editing.expiresOn}
              error={editErrors.expiresOn}
              onChange={(name, value) => setEditing((current) => ({ ...current, expiresOn: value }))}
            />
          </FieldGrid>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" className="btn-secondary h-10" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary h-10"
              onClick={() => saveEdit().catch((error) => setNotice({ type: "error", text: errMsg(error) }))}
            >
              Save document
            </button>
          </div>
        </section>
      )}

      <section aria-labelledby="documents-table" className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="documents-table" className="cp-heading">
            All documents
          </h3>
          <label className="relative w-full max-w-xs">
            <span className="sr-only">Search documents</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              className="field-control pl-9"
              placeholder="Search name, number, category"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
        <ChipFilter
          label="Status"
          options={DOCUMENT_STATUSES.map((item) => ({ ...item, label: `${item.label} (${counts[item.value] || 0})` }))}
          value={status}
          onChange={setStatus}
        />
        <DataTable
          caption="Company documents"
          columns={columns}
          rows={visible}
          loading={documents === null}
          emptyMessage={documents?.length ? "No documents match." : "No documents yet. Drop files above to add them."}
        />
      </section>
    </div>
  );
}
