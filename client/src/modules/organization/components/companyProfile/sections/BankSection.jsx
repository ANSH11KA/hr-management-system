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
  getTaxSection,
  listBankAccounts,
  listBanks,
  lookupIfsc,
  reviewBankAccount,
  serverFieldErrors,
  updateBankAccount,
  uploadCompanyDocument,
} from "../../../services/companyProfileService";
import { ACCOUNT_TYPES, BANK_APPROVAL, BANK_VERIFICATION, labelOf } from "../../../config/companyOptions";
import { validateIfsc } from "../../../utils/companyValidators.js";
import { bankForIfsc, findBank, gstinOptions, ifscBankError, onlyGstin, purposeLabel, purposeOptions } from "../../../utils/bankRules.js";

// 04 Bank accounts (spec §4/04). Maker-checker: every add or edit is a
// request that a second user with organization.company.approve approves.
// Full account numbers are never received from the server.

const APPROVE_PERMISSION = "organization.company.approve";

const EMPTY_FORM = {
  serialNo: "",
  gstRegistration: "",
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
    serialNo: source.serialNo || "",
    gstRegistration: source.gstRegistration?._id || source.gstRegistration || "",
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

const SERIAL = /^[A-Za-z0-9][A-Za-z0-9 /_.-]{0,29}$/;

// Account numbers: digits only, at most 18 (blocked while typing).
const digitsOnly = (value) => String(value || "").replace(/\D/g, "").slice(0, 18);

// Bank search over ~1,400 names: names starting with the text first, then
// names or codes containing it; at most 50 shown.
const filterBanks = (options, typed) => {
  const needle = String(typed || "").trim().toLowerCase();
  if (!needle) return options.slice(0, 50);
  const starts = [];
  const contains = [];
  for (const option of options) {
    const name = option.label.toLowerCase();
    if (name.startsWith(needle)) starts.push(option);
    else if (name.includes(needle) || option.detail.toLowerCase().includes(needle)) contains.push(option);
  }
  return [...starts, ...contains].slice(0, 50);
};

// Same rules as the server (companyBankService.validateRequest).
const validateForm = (form, { editing, hasProof, banks }) => {
  const errors = {};
  if (!form.bankName.trim()) errors.bankName = "Choose the bank.";
  else if (banks && !findBank(banks, form.bankName)) errors.bankName = "Choose the bank from the list.";

  if (!form.serialNo.trim()) errors.serialNo = "Enter the account serial no.";
  else if (!SERIAL.test(form.serialNo.trim())) errors.serialNo = "Use up to 30 letters, digits, spaces or / - _ .";
  if (!form.gstRegistration) errors.gstRegistration = "Select the GSTIN this account belongs to.";

  if (!form.holderName.trim()) errors.holderName = "Enter the account holder name.";

  const ifsc = validateIfsc(form.ifsc);
  if (!ifsc.ok) errors.ifsc = ifsc.error;
  else if (!ifsc.value) errors.ifsc = "Enter the IFSC.";
  else if (banks && ifscBankError(banks, form.bankName, ifsc.value)) errors.ifsc = ifscBankError(banks, form.bankName, ifsc.value);

  if (form.branch.trim().length > 300) errors.branch = "Must not exceed 300 characters.";

  const number = form.accountNumber;
  const confirm = form.confirmAccountNumber;
  if (number || !editing) {
    if (!number) errors.accountNumber = "Enter the account number.";
    else if (!/^\d{9,18}$/.test(number)) errors.accountNumber = "Account number must be 9 to 18 digits.";
    else if (number !== confirm) errors.confirmAccountNumber = "The account numbers don't match.";
  }

  if (!hasProof) errors.proofDocument = "Upload a cancelled cheque or bank letter.";
  return errors;
};

// Field-by-field summary of a pending change for reviewers.
const gstinLabel = (value) => (value?.number ? `${value.number}${value.state ? ` · ${value.state}` : ""}` : value ? "Selected" : "");

const reviewFields = (company) => [
  ["serialNo", "Serial no."],
  ["gstRegistration", "GSTIN", gstinLabel],
  ["holderName", "Holder"],
  ["accountNumberMasked", "Account number"],
  ["bankName", "Bank"],
  ["ifsc", "IFSC"],
  ["branch", "Branch address"],
  ["accountType", "Type", (value) => labelOf(ACCOUNT_TYPES, value)],
  ["purposes", "Purpose", (value) => (value || []).map((item) => purposeLabel(company, item)).join(", ")],
  ["isPrimary", "Primary", (value) => (value ? "Yes" : "No")],
  ["proofDocument", "Proof", (value) => value?.file?.originalName || (value ? "New file" : "")],
];

function PendingChange({ account, company }) {
  const change = account.pendingChange;
  if (!change) return null;

  if (change.action === "close") {
    return (
      <div className="rounded-lg bg-amber-50 p-3 text-xs">
        <p className="font-semibold text-amber-900">Requested: close this account</p>
        {change.closeReason && <p className="mt-1 text-slate-700">Reason: {change.closeReason}</p>}
      </div>
    );
  }

  const rows = reviewFields(company).filter(([key]) => change[key] !== undefined)
    .map(([key, label, format = (value) => value ?? ""]) => {
      const before = account.isNew ? "" : String(format(account[key]) ?? "");
      const after = String(format(change[key]) ?? "");
      return { key, label, before, after };
    })
    .filter((row) => account.isNew || row.before !== row.after);

  if (!rows.length) return null;

  return (
    <div className="rounded-lg bg-amber-50 p-3 text-xs">
      <p className="mb-2 font-semibold text-amber-900">{account.isNew ? "Requested account" : "Requested change"}</p>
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

function AccountCard({ account, company, companyId, me, canManage, canApprove, busy, onEdit, onReview, onError }) {
  const closeable = canManage && !account.isNew && account.status !== "closed";
  const verification = BANK_VERIFICATION[account.verificationStatus] || BANK_VERIFICATION.pending;
  const approval = BANK_APPROVAL[account.approvalStatus] || BANK_APPROVAL.pending_approval;
  const pending = account.approvalStatus === "pending_approval";
  const ownRequest = sameUser(account.requestedBy, me);
  const canReview = canApprove && pending && !ownRequest;
  const canVerify = canApprove && !ownRequest && !account.isNew && account.verificationStatus !== "verified" && !pending;

  return (
    <article className="card flex flex-col gap-4 p-4" aria-label={`${account.bankName || account.ifsc} ${account.accountNumberMasked}`}>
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
        <p className="font-mono text-xs text-slate-500">
          {account.ifsc}
          {account.branch && <span className="font-sans"> · {account.branch}</span>}
        </p>
        <p className="text-xs text-slate-500">{account.holderName}</p>
        <p className="text-xs text-slate-500">
          {account.serialNo ? `Serial no. ${account.serialNo}` : null}
          {account.serialNo && account.gstRegistration ? " · " : null}
          {account.gstRegistration?.number ? `GSTIN ${account.gstRegistration.number}` : null}
        </p>
        {account.missing?.length > 0 && account.status !== "closed" && (
          <p className="mt-1 text-xs font-medium text-amber-700">
            {account.missing.map((field) => (field === "serialNo" ? "Serial no." : "GSTIN")).join(" and ")} missing: add{" "}
            {account.missing.length > 1 ? "them" : "it"} at the next edit.
          </p>
        )}
      </div>

      {account.purposes?.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Purpose">
          {account.purposes.map((purpose) => (
            <li key={purpose} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
              {purposeLabel(company, purpose)}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <StatusBadge value={account.approvalStatus} label={approval.label} tone={approval.tone} />
        {!account.isNew && <StatusBadge value={account.verificationStatus} label={verification.label} tone={verification.tone} />}
        {(account.ifscUnconfirmed || account.pendingChange?.ifscUnconfirmed) && (
          <span title="The IFSC lookup was unavailable when this was saved, so the IFSC wasn't matched to the bank. Edit and save again to check it.">
            <StatusBadge value="ifsc_unconfirmed" label="IFSC not confirmed" tone="warn" />
          </span>
        )}
      </div>

      <PendingChange account={account} company={company} />

      <div className="text-xs text-slate-500">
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
  // A lookup failure only (the branch address itself goes into its field).
  const [ifscHint, setIfscHint] = useState(null);
  // The branch address the IFSC lookup filled: shown with a green tick
  // until it's edited.
  const [branchFromLookup, setBranchFromLookup] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // The bundled bank list and the company's GSTIN registrations.
  const [banks, setBanks] = useState(null);
  const [gstins, setGstins] = useState([]);

  useEffect(() => {
    let ignore = false;
    listBankAccounts(company._id)
      .then((items) => !ignore && setAccounts(items))
      .catch((error) => !ignore && setLoadError(errMsg(error)));
    listBanks()
      .then((items) => !ignore && setBanks(items))
      .catch(() => !ignore && setBanks(null));
    getTaxSection(company._id)
      .then((data) => !ignore && setGstins((data.registrations || []).filter((item) => item.type === "gstin")))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [company._id]);

  const bankOptions = useMemo(() => (banks || []).map((bank) => ({ value: bank.name, label: bank.name, detail: bank.codes.join(", ") })), [banks]);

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
    setBranchFromLookup("");
  };

  const openEditor = (account) => {
    setNotice(null);
    setEditor(account ? { mode: "edit", account } : { mode: "new" });
    const next = account ? formFromAccount(account) : { ...EMPTY_FORM };
    // The company's only GSTIN is selected automatically.
    if (!next.gstRegistration) next.gstRegistration = onlyGstin(gstins);
    setForm(next);
    setProofFile(null);
    setErrors({});
    setIfscHint(null);
    setBranchFromLookup("");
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
      lookupIfsc(check.value)
        .then((result) => {
          if (ignore) return;
          const address = result.branchAddress || [result.branch, result.city, result.state].filter(Boolean).join(", ");
          setForm((current) => {
            if (current.ifsc.trim().toUpperCase() !== check.value) return current;
            // The full branch address goes into its field (editable). An
            // empty bank is filled from the IFSC's code.
            const bank = current.bankName || bankForIfsc(banks, check.value)?.name || "";
            return { ...current, bankName: bank, branch: address || current.branch };
          });
          if (address) setBranchFromLookup(address);
          setErrors((current) => ({ ...current, branch: undefined }));
        })
        .catch((error) => {
          if (!ignore) setIfscHint({ tone: "warn", text: errMsg(error) });
        });
    }, 350);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [ifscValue, editor, banks]);

  const replaceAccount = (account) =>
    setAccounts((current) => {
      const list = current || [];
      const exists = list.some((item) => item._id === account._id);
      const next = exists ? list.map((item) => (item._id === account._id ? account : item)) : [...list, account];
      // Approving a primary clears it elsewhere on the server.
      return account.isPrimary ? next.map((item) => (item._id === account._id ? item : { ...item, isPrimary: false })) : next;
    });

  const submit = async () => {
    const validation = validateForm(form, { editing: Boolean(editingAccount), hasProof: Boolean(proofFile || existingProof), banks });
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
        serialNo: form.serialNo.trim(),
        gstRegistration: form.gstRegistration,
        holderName: form.holderName.trim(),
        ifsc: ifscValue,
        bankName: form.bankName.trim(),
        branch: form.branch.trim(),
        accountNumber: form.accountNumber,
        confirmAccountNumber: form.confirmAccountNumber,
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
              company={company}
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
            <h3 id="bank-form-title" className="cp-heading">
              {editingAccount ? `Edit account ${editingAccount.accountNumberMasked}` : "Add bank account"}
            </h3>
          </div>


          {/* Row 1: bank, serial no., primary. Row 2: proof, GSTIN. */}
          <FieldGrid>
            <FormField
              field={{
                name: "bankName",
                label: "Bank name",
                kind: "combobox",
                size: "l",
                required: true,
                maxLength: 120,
                options: bankOptions,
                filter: filterBanks,
                placeholder: banks ? "Search banks" : "Loading banks…",
                noOptionsText: "No bank by that name.",
                emptyText: "No bank by that name.",
              }}
              value={form.bankName}
              error={errors.bankName}
              onChange={(name, value) => {
                setField(name, value);
                setErrors((current) => ({ ...current, ifsc: undefined }));
              }}
            />
            <FormField
              field={{ name: "serialNo", label: "Account serial no.", size: "s", required: true, maxLength: 30, hint: "Your company's own number." }}
              value={form.serialNo}
              error={errors.serialNo}
              onChange={setField}
            />
            <FormField
              field={{ name: "isPrimary", label: "Primary account", kind: "checkbox", size: "m", hint: "Only one account can be primary." }}
              value={form.isPrimary}
              onChange={setField}
            />
          </FieldGrid>

          <FieldGrid>
            <FormField
              field={{ name: "proofDocument", label: "Cancelled cheque or bank letter", kind: "file", required: true, size: "l" }}
              value={proofFile || storedFile(existingProof)}
              error={errors.proofDocument}
              fileProps={{ compact: true }}
              onChange={(name, file) => {
                setProofFile(file);
                setErrors((current) => ({ ...current, proofDocument: undefined }));
              }}
            />
            <FormField
              field={{
                name: "gstRegistration",
                label: "GSTIN",
                kind: "select",
                size: "l",
                required: true,
                options: gstinOptions(gstins),
                hint: gstins.length ? undefined : "Add the company's GSTIN under Tax registrations first.",
              }}
              value={form.gstRegistration}
              error={errors.gstRegistration}
              onChange={setField}
            />
          </FieldGrid>

          <FieldGrid>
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
                const ifsc = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
                setField(name, ifsc);
                const mismatch = banks && ifsc.length >= 4 ? ifscBankError(banks, form.bankName, ifsc) : "";
                if (mismatch) setErrors((current) => ({ ...current, ifsc: mismatch }));
              }}
            />
            <FormField
              field={{ name: "branch", label: "Branch address", rule: "longAddress", kind: "textarea", size: "xl", rows: 3, maxLength: 300 }}
              value={form.branch}
              error={errors.branch}
              mark={branchFromLookup && form.branch === branchFromLookup ? { state: "verified", source: "IFSC lookup" } : undefined}
              onChange={setField}
            />
          </FieldGrid>

          <FieldGrid>
            <FormField
              field={{ name: "holderName", label: "Account holder name", rule: "orgName", required: true, maxLength: 120 }}
              value={form.holderName}
              error={errors.holderName}
              onChange={setField}
            />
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
              onChange={(name, value) => setField(name, digitsOnly(value))}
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
              onChange={(name, value) => setField(name, digitsOnly(value))}
            />
            <FormField
              field={{ name: "accountType", label: "Account type", kind: "select", required: true, options: ACCOUNT_TYPES }}
              value={form.accountType}
              error={errors.accountType}
              onChange={setField}
            />
            <FormField
              field={{
                name: "purposes",
                label: "Purpose",
                kind: "chips",
                options: purposeOptions(company, editingAccount?.purposes || []),
                fullWidth: true,
                hint: "The list is set in 09 Settings.",
              }}
              value={form.purposes}
              error={errors.purposes}
              onChange={setField}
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
