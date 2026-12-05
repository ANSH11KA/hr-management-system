import { useEffect, useMemo, useState } from "react";
import { Landmark, Plus } from "lucide-react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import InfoBanner from "../../../../../components/form/InfoBanner";
import { formatBytes } from "../../../../../components/form/uploadLimits";
import StatusBadge from "../../../../../components/shared/StatusBadge";
import Alert from "../../../../../components/shared/Alert";
import { useAuth } from "../../../../../hooks/useAuth";
import { errMsg } from "../../../../../api";
import DocumentButton from "./DocumentButton";
import useSectionBridge from "../../../hooks/useSectionBridge";
import {
  createBankAccount,
  listBankAccounts,
  lookupIfsc,
  reviewBankAccount,
  serverFieldErrors,
  updateBankAccount,
  uploadCompanyDocument,
} from "../../../services/companyProfileService";
import { ACCOUNT_PURPOSES, ACCOUNT_TYPES, BANK_APPROVAL, BANK_VERIFICATION, labelOf } from "../../../config/companyOptions";
import { validateIfsc } from "../../../utils/companyValidators.js";

// 04 Bank accounts (spec §4/04). Maker-checker: every add or edit is a
// request that a second user with organization.company.approve approves.
// Full account numbers are never received from the server.

const APPROVE_PERMISSION = "organization.company.approve";

const EMPTY_FORM = {
  holderName: "",
  ifsc: "",
  bankName: "",
  branch: "",
  accountNumber: "",
  confirmAccountNumber: "",
  accountType: "current",
  isPrimary: false,
  purposes: [],
};

const formatDateTime = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(
        new Date(value)
      )
    : "";

const storedFile = (document) =>
  document && {
    name: document.file?.originalName || "Uploaded file",
    meta: formatBytes(document.file?.size),
  };

const sameUser = (a, b) => Boolean(a) && Boolean(b) && String(a?._id || a) === String(b?._id || b);

const formFromAccount = (account) => {
  const source = { ...account, ...(account.pendingChange || {}) };
  return {
    holderName: source.holderName || "",
    ifsc: source.ifsc || "",
    bankName: source.bankName || "",
    branch: source.branch || "",
    accountNumber: "",
    confirmAccountNumber: "",
    accountType: source.accountType || "current",
    isPrimary: Boolean(source.isPrimary),
    purposes: source.purposes || [],
  };
};

const validateForm = (form, { editing, hasProof }) => {
  const errors = {};
  if (!form.holderName.trim()) errors.holderName = "Enter the account holder name.";

  const ifsc = validateIfsc(form.ifsc);
  if (!ifsc.ok) errors.ifsc = ifsc.error;
  else if (!ifsc.value) errors.ifsc = "Enter the IFSC.";

  const number = form.accountNumber.replace(/\s+/g, "");
  const confirm = form.confirmAccountNumber.replace(/\s+/g, "");
  if (number || !editing) {
    if (!number) errors.accountNumber = "Enter the account number.";
    else if (!/^\d{6,20}$/.test(number)) errors.accountNumber = "Account number must be 6 to 20 digits.";
    else if (number !== confirm) errors.confirmAccountNumber = "The account numbers don't match.";
  }

  if (!hasProof) errors.proofDocument = "Upload a cancelled cheque or bank letter.";
  return errors;
};

// Field-by-field summary of a pending change for reviewers.
const REVIEW_FIELDS = [
  ["holderName", "Holder"],
  ["accountNumberMasked", "Account number"],
  ["ifsc", "IFSC"],
  ["bankName", "Bank"],
  ["branch", "Branch"],
  ["accountType", "Type", (value) => labelOf(ACCOUNT_TYPES, value)],
  ["purposes", "Purpose", (value) => (value || []).map((item) => labelOf(ACCOUNT_PURPOSES, item)).join(", ")],
  ["isPrimary", "Primary", (value) => (value ? "Yes" : "No")],
  ["proofDocument", "Proof", (value) => value?.file?.originalName || (value ? "New file" : "")],
];

function PendingChange({ account }) {
  const change = account.pendingChange;
  if (!change) return null;

  if (change.action === "close") {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs">
        <p className="font-semibold text-amber-900">Requested: close this account</p>
        {change.closeReason && <p className="mt-1 text-slate-700">Reason: {change.closeReason}</p>}
      </div>
    );
  }

  const rows = REVIEW_FIELDS.filter(([key]) => change[key] !== undefined)
    .map(([key, label, format = (value) => value ?? ""]) => {
      const before = account.isNew ? "" : String(format(account[key]) ?? "");
      const after = String(format(change[key]) ?? "");
      return { key, label, before, after };
    })
    .filter((row) => account.isNew || row.before !== row.after);

  if (!rows.length) return null;

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs">
      <p className="mb-1.5 font-semibold text-amber-900">{account.isNew ? "Requested account" : "Requested change"}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map((row) => (
          <div key={row.key} className="contents">
            <dt className="text-slate-500">{row.label}</dt>
            <dd className="min-w-0 break-words text-slate-800">
              {!account.isNew && row.before && <span className="text-slate-400 line-through">{row.before}</span>}
              {!account.isNew && row.before && " → "}
              <span className="font-medium">{row.after || "—"}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function AccountCard({ account, companyId, me, canManage, canApprove, busy, onEdit, onReview, onError }) {
  const closeable = canManage && !account.isNew && account.status !== "closed";
  const verification = BANK_VERIFICATION[account.verificationStatus] || BANK_VERIFICATION.pending;
  const approval = BANK_APPROVAL[account.approvalStatus] || BANK_APPROVAL.pending_approval;
  const pending = account.approvalStatus === "pending_approval";
  const ownRequest = sameUser(account.requestedBy, me);
  const canReview = canApprove && pending && !ownRequest;
  const canVerify = canApprove && !ownRequest && !account.isNew && account.verificationStatus !== "verified" && !pending;

  return (
    <article className="card flex flex-col gap-4 p-5" aria-label={`${account.bankName || account.ifsc} ${account.accountNumberMasked}`}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-indigo-50 text-base font-semibold text-indigo-700"
        >
          {(account.bankName || account.ifsc || "?").charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{account.bankName || "Bank not set"}</p>
          <p className="text-xs text-slate-500">{labelOf(ACCOUNT_TYPES, account.accountType) || "Account"} account</p>
        </div>
        {account.isPrimary && <StatusBadge value="primary" label="Primary" tone="info" />}
      </div>

      <div>
        <p className="font-mono text-base tracking-wider text-slate-900">•••• •••• {account.accountNumberLast4}</p>
        <p className="mt-0.5 font-mono text-xs text-slate-500">
          {account.ifsc}
          {account.branch && <span className="font-sans"> · {account.branch}</span>}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">{account.holderName}</p>
      </div>

      {account.purposes?.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Purpose">
          {account.purposes.map((purpose) => (
            <li key={purpose} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">
              {labelOf(ACCOUNT_PURPOSES, purpose)}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-1.5">
        <StatusBadge value={account.approvalStatus} label={approval.label} tone={approval.tone} />
        {!account.isNew && <StatusBadge value={account.verificationStatus} label={verification.label} tone={verification.tone} />}
      </div>

      <PendingChange account={account} />

      <div className="space-y-0.5 text-xs text-slate-500">
        {account.requestedBy && pending && (
          <p>
            Submitted by {ownRequest ? "you" : account.requestedBy.name} · {formatDateTime(account.requestedAt)}
          </p>
        )}
        {account.approvedBy && (
          <p>
            Approved by {sameUser(account.approvedBy, me) ? "you" : account.approvedBy.name} · {formatDateTime(account.approvedAt)}
          </p>
        )}
        {account.rejectedAt && (
          <p className="text-red-700">
            {account.isNew ? "Rejected" : "Last change rejected"} by {account.rejectedBy?.name} · {formatDateTime(account.rejectedAt)}
            {account.rejectionReason && `: ${account.rejectionReason}`}
          </p>
        )}
        {account.verifiedAt && account.verificationStatus !== "pending" && (
          <p>
            {account.verificationMethod === "penny_drop" ? "Penny drop" : "Marked"} {verification.label.toLowerCase()}
            {account.verifiedBy?.name && ` by ${account.verifiedBy.name}`} · {formatDateTime(account.verifiedAt)}
          </p>
        )}
        {pending && ownRequest && canApprove && <p>Another approver has to review your request.</p>}
        {pending && !ownRequest && <p>Locked until this request is approved, rejected or withdrawn by its submitter.</p>}
        {!pending && ownRequest && canApprove && !account.isNew && account.verificationStatus !== "verified" && (
          <p>You submitted the last change, so another approver has to verify this account.</p>
        )}
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <DocumentButton
          companyId={companyId}
          document={account.pendingChange?.proofDocument || account.proofDocument}
          label="Proof"
          onError={onError}
        />
        <span className="flex-1" />
        {closeable && !pending && (
          <button
            type="button"
            className="h-9 px-2 text-sm font-medium text-slate-500 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-slate-500"
            disabled={busy || account.isPrimary}
            title={account.isPrimary ? "Make another account primary before closing this one." : undefined}
            onClick={() => onReview(account, "close")}
          >
            Close account
          </button>
        )}
        {canManage && pending && ownRequest && (
          <button type="button" className="btn-secondary h-9 px-3 text-sm" disabled={busy} onClick={() => onReview(account, "withdraw")}>
            Withdraw request
          </button>
        )}
        {canManage && !pending && (
          <button type="button" className="btn-secondary h-9 px-3 text-sm" disabled={busy} onClick={() => onEdit(account)}>
            Edit
          </button>
        )}
        {canReview && (
          <>
            <button type="button" className="btn-secondary h-9 px-3 text-sm" disabled={busy} onClick={() => onReview(account, "reject")}>
              Reject
            </button>
            <button type="button" className="btn-primary h-9 px-3 text-sm" disabled={busy} onClick={() => onReview(account, "approve")}>
              Approve
            </button>
          </>
        )}
        {canVerify && (
          <>
            {account.verificationStatus !== "rejected" && (
              <button
                type="button"
                className="btn-secondary h-9 px-3 text-sm"
                disabled={busy}
                onClick={() => onReview(account, "verify", { status: "rejected" })}
              >
                Mark failed
              </button>
            )}
            <button
              type="button"
              className="btn-primary h-9 px-3 text-sm"
              disabled={busy}
              onClick={() => onReview(account, "verify", { status: "verified" })}
            >
              Mark verified
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export default function BankSection({ company, setDirty, registerActions, onCompanyChange }) {
  const { user } = useAuth();
  const permissions = useMemo(() => user?.permissions || [], [user]);
  const canApprove = permissions.includes(APPROVE_PERMISSION);
  const canManage = true; // the section is only reachable with organization.company.manage
  const me = user?.id || user?._id;

  const [accounts, setAccounts] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState(null);
  const [busyId, setBusyId] = useState(null);

  // Add/edit form: null (closed), { mode: "new" } or { mode: "edit", account }.
  const [editor, setEditor] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [proofFile, setProofFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [ifscHint, setIfscHint] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let ignore = false;
    listBankAccounts(company._id)
      .then((items) => !ignore && setAccounts(items))
      .catch((error) => !ignore && setLoadError(errMsg(error)));
    return () => {
      ignore = true;
    };
  }, [company._id]);

  const editingAccount = editor?.mode === "edit" ? editor.account : null;
  const initialForm = editingAccount ? formFromAccount(editingAccount) : EMPTY_FORM;
  const dirty = Boolean(editor) && (JSON.stringify(form) !== JSON.stringify(initialForm) || Boolean(proofFile));
  const existingProof = editingAccount ? editingAccount.pendingChange?.proofDocument || editingAccount.proofDocument : null;

  const closeEditor = () => {
    setEditor(null);
    setForm(EMPTY_FORM);
    setProofFile(null);
    setErrors({});
    setIfscHint(null);
  };

  const openEditor = (account) => {
    setNotice(null);
    setEditor(account ? { mode: "edit", account } : { mode: "new" });
    setForm(account ? formFromAccount(account) : EMPTY_FORM);
    setProofFile(null);
    setErrors({});
    setIfscHint(null);
  };

  const setField = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => {
      const next = { ...current };
      delete next[name];
      if (name === "accountNumber") delete next.confirmAccountNumber;
      return next;
    });
  };

  // IFSC lookup once the code is complete and valid.
  const ifscValue = form.ifsc.trim().toUpperCase();
  useEffect(() => {
    const check = validateIfsc(ifscValue);
    if (!editor || !check.ok || !check.value) return undefined;

    let ignore = false;
    const timer = setTimeout(() => {
      setIfscHint({ tone: undefined, text: "Looking up the branch…" });
      lookupIfsc(check.value)
        .then((result) => {
          if (ignore) return;
          setForm((current) =>
            current.ifsc.trim().toUpperCase() === check.value
              ? { ...current, bankName: result.bank || current.bankName, branch: result.branch || current.branch }
              : current
          );
          setIfscHint({ tone: "ok", text: [result.bank, result.branch, result.city].filter(Boolean).join(" · ") });
        })
        .catch((error) => {
          if (!ignore) setIfscHint({ tone: "warn", text: errMsg(error) });
        });
    }, 350);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [ifscValue, editor]);

  const replaceAccount = (account) =>
    setAccounts((current) => {
      const list = current || [];
      const exists = list.some((item) => item._id === account._id);
      const next = exists ? list.map((item) => (item._id === account._id ? account : item)) : [...list, account];
      // Approving a primary clears it elsewhere on the server.
      return account.isPrimary ? next.map((item) => (item._id === account._id ? item : { ...item, isPrimary: false })) : next;
    });

  const submit = async () => {
    const validation = validateForm(form, { editing: Boolean(editingAccount), hasProof: Boolean(proofFile || existingProof) });
    if (Object.keys(validation).length) {
      setErrors(validation);
      throw new Error("Please fix the highlighted fields.");
    }

    setSubmitting(true);
    try {
      let proofDocument = existingProof?._id || null;
      if (proofFile) {
        const uploaded = await uploadCompanyDocument(company._id, proofFile, { category: "cancelled_cheque" });
        proofDocument = uploaded._id;
      }

      const payload = {
        holderName: form.holderName.trim(),
        ifsc: ifscValue,
        bankName: form.bankName.trim(),
        branch: form.branch.trim(),
        accountNumber: form.accountNumber.replace(/\s+/g, ""),
        confirmAccountNumber: form.confirmAccountNumber.replace(/\s+/g, ""),
        accountType: form.accountType,
        isPrimary: form.isPrimary,
        purposes: form.purposes,
        proofDocument,
      };

      const result = editingAccount
        ? await updateBankAccount(company._id, editingAccount._id, payload)
        : await createBankAccount(company._id, payload);

      replaceAccount(result.account);
      onCompanyChange(result.company);
      closeEditor();
      setNotice({ type: "success", text: result.message || "Submitted for approval." });
      return result.company;
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) setErrors(fields);
      throw error;
    } finally {
      setSubmitting(false);
    }
  };

  const submitFromForm = async (event) => {
    event.preventDefault();
    try {
      await submit();
    } catch (error) {
      setNotice({ type: "error", text: errMsg(error) });
    }
  };

  useSectionBridge({ dirty, save: submit, cancel: closeEditor, setDirty, registerActions });

  const review = async (account, action, body = {}) => {
    let payload = body;
    if (action === "reject") {
      const reason = window.prompt("Reason for rejecting (optional):", "");
      if (reason === null) return;
      payload = { reason };
    }
    if (action === "close") {
      const reason = window.prompt(
        `Close ${account.bankName || "this account"} ${account.accountNumberMasked}? It is kept as a closed account, never deleted, and a second person has to approve.

Reason:`,
        ""
      );
      if (reason === null) return;
      if (!reason.trim()) {
        setNotice({ type: "error", text: "Give a reason to close the account." });
        return;
      }
      payload = { reason: reason.trim() };
    }
    if (action === "withdraw") {
      const what = account.pendingChange?.action === "close" ? "close request" : account.isNew ? "new account request" : "change";
      if (!window.confirm(`Withdraw your ${what}? It will no longer wait for approval.`)) return;
    }
    const closing = account.pendingChange?.action === "close";
    if (
      action === "approve" &&
      !window.confirm(closing ? "Approve closing this account? It will be kept as a closed account." : "Approve this bank account change?")
    ) {
      return;
    }

    setBusyId(account._id);
    setNotice(null);
    try {
      const result = await reviewBankAccount(company._id, account._id, action, payload);
      replaceAccount(result.account);
      onCompanyChange(result.company);
      setNotice({ type: "success", text: result.message });
    } catch (error) {
      setNotice({ type: "error", text: errMsg(error) });
    } finally {
      setBusyId(null);
    }
  };

  if (loadError) return <Alert msg={{ type: "error", text: loadError }} />;

  // Closed accounts are kept (never deleted) and listed separately.
  const openAccounts = (accounts || []).filter((account) => account.status !== "closed");
  const closedAccounts = (accounts || []).filter((account) => account.status === "closed");

  return (
    <div className="space-y-6">
      <InfoBanner variant="warning" title="Maker-checker">
        New or changed accounts stay <strong>Pending approval</strong> until a second user approves them, and are used for
        payments only after verification (penny drop, or marked verified by an approver). Closing an account needs the
        same approval; closed accounts are kept, never deleted. While a request is waiting, the account is locked; the
        person who submitted it can withdraw it.
        {!canApprove && " You can submit changes; someone with approval rights has to approve them."}
      </InfoBanner>

      <Alert msg={notice} />

      {accounts === null ? (
        <p className="card p-6 text-sm text-slate-500" role="status">
          Loading bank accounts…
        </p>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
          {openAccounts.map((account) => (
            <AccountCard
              key={account._id}
              account={account}
              companyId={company._id}
              me={me}
              canManage={canManage}
              canApprove={canApprove}
              busy={busyId === account._id || submitting}
              onEdit={openEditor}
              onReview={review}
              onError={(text) => setNotice({ type: "error", text })}
            />
          ))}

          {!editor && (
            <button
              type="button"
              onClick={() => openEditor(null)}
              className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-sm font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-700"
            >
              <Plus size={20} aria-hidden="true" />
              Add bank account
            </button>
          )}
        </div>
      )}

      {closedAccounts.length > 0 && (
        <details className="card group p-0">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
            <span>Closed accounts ({closedAccounts.length})</span>
            <span aria-hidden="true" className="text-slate-400 transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {closedAccounts.map((account) => (
              <li key={account._id} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-6 py-3 text-sm">
                <span className="min-w-[160px] font-medium text-slate-800">{account.bankName || account.ifsc}</span>
                <span className="font-mono text-slate-600">•••• {account.accountNumberLast4}</span>
                <span className="font-mono text-xs text-slate-500">{account.ifsc}</span>
                <span className="flex-1 text-xs text-slate-500">
                  Closed {formatDateTime(account.closedAt)}
                  {account.closedBy?.name && ` · approved by ${account.closedBy.name}`}
                  {account.closeReason && ` · ${account.closeReason}`}
                </span>
                <DocumentButton
                  companyId={company._id}
                  document={account.proofDocument}
                  label="Proof"
                  onError={(text) => setNotice({ type: "error", text })}
                />
              </li>
            ))}
          </ul>
        </details>
      )}

      {editor && (
        <form onSubmit={submitFromForm} noValidate className="card space-y-6 p-6" aria-labelledby="bank-form-title">
          <div className="flex items-center gap-2">
            <Landmark size={18} className="text-indigo-600" aria-hidden="true" />
            <h3 id="bank-form-title" className="text-base font-semibold text-slate-900">
              {editingAccount ? `Edit account ${editingAccount.accountNumberMasked}` : "Add bank account"}
            </h3>
          </div>


          <FieldGrid>
            <FormField
              field={{ name: "holderName", label: "Account holder name", required: true, maxLength: 120 }}
              value={form.holderName}
              error={errors.holderName}
              onChange={setField}
            />
            <FormField
              field={{
                name: "ifsc",
                label: "IFSC",
                required: true,
                mono: true,
                maxLength: 11,
                placeholder: "HDFC0001234",
                hint: ifscHint?.text,
                hintTone: ifscHint?.tone,
              }}
              value={form.ifsc}
              error={errors.ifsc}
              onChange={(name, value) => {
                setIfscHint(null);
                setField(name, value.toUpperCase());
              }}
            />
            <FormField
              field={{ name: "bankName", label: "Bank name", maxLength: 120, hint: "Filled from the IFSC when the lookup works." }}
              value={form.bankName}
              onChange={setField}
            />
            <FormField field={{ name: "branch", label: "Branch", maxLength: 120 }} value={form.branch} onChange={setField} />
            <FormField
              field={{
                name: "accountNumber",
                label: "Account number",
                kind: "secret",
                required: !editingAccount,
                inputMode: "numeric",
                autoComplete: "off",
                hint: editingAccount ? `Leave blank to keep ${editingAccount.accountNumberMasked}.` : undefined,
              }}
              value={form.accountNumber}
              error={errors.accountNumber}
              onChange={setField}
            />
            <FormField
              field={{
                name: "confirmAccountNumber",
                label: "Confirm account number",
                kind: "secret",
                required: !editingAccount || Boolean(form.accountNumber),
                inputMode: "numeric",
                autoComplete: "off",
              }}
              value={form.confirmAccountNumber}
              error={errors.confirmAccountNumber}
              onChange={setField}
            />
            <FormField
              field={{ name: "accountType", label: "Account type", kind: "select", required: true, options: ACCOUNT_TYPES }}
              value={form.accountType}
              error={errors.accountType}
              onChange={setField}
            />
            <FormField
              field={{ name: "isPrimary", label: "Primary account", kind: "checkbox", hint: "Only one account can be primary." }}
              value={form.isPrimary}
              onChange={setField}
            />
            <FormField
              field={{ name: "purposes", label: "Purpose", kind: "chips", options: ACCOUNT_PURPOSES, fullWidth: true }}
              value={form.purposes}
              error={errors.purposes}
              onChange={setField}
            />
            <FormField
              field={{ name: "proofDocument", label: "Cancelled cheque or bank letter", kind: "file", required: true, fullWidth: true }}
              value={proofFile || storedFile(existingProof)}
              error={errors.proofDocument}
              fileProps={{ compact: true }}
              onChange={(name, file) => {
                setProofFile(file);
                setErrors((current) => ({ ...current, proofDocument: undefined }));
              }}
            />
          </FieldGrid>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" className="btn-secondary h-10" onClick={closeEditor} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn-primary h-10" disabled={submitting}>
              {submitting ? "Submitting…" : "Submit for approval"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
