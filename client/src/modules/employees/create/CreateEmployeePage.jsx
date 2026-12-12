import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, CircleCheck, UserPlus } from "lucide-react";

import { errMsg } from "../../../api";
import useAppHeaderHeight from "../../../hooks/useAppHeaderHeight";
import SectionStatusIcon from "../../organization/components/companyProfile/SectionStatusIcon";
import InviteLink from "./components/InviteLink";
import { createEmployee, deleteDraft, directoryNamesForPin, getDraft, listDrafts } from "./employeeCreateService";
import {
  SECTIONS,
  cleanInput,
  emptyForm,
  fieldId,
  fieldsFor,
  formFromDraft,
  getIn,
  inputProps,
  backgroundUploads,
  problems as listProblems,
  sectionStatus,
  toCreatePayload,
} from "./formModel";
import { applyVerified, chooseValue, editField, evaluate, fieldMarks, openChecks } from "./autoVerify";
import { aadhaarFieldValue } from "../aadhaarInput";
import useDraftAutosave from "./useDraftAutosave";
import { STATUS_ICON } from "./sections/statusIcon";
import PersonalSection from "./sections/PersonalSection";
import IdentitySection from "./sections/IdentitySection";
import ContactSection from "./sections/ContactSection";
import JobSection from "./sections/JobSection";
import BankSection from "./sections/BankSection";
import EducationSection from "./sections/EducationSection";
import ExperienceSection from "./sections/ExperienceSection";
import DocumentsSection from "./sections/DocumentsSection";
import LoginSection from "./sections/LoginSection";
import ReviewSection from "./sections/ReviewSection";
import { scrollPage } from "../../../utils/scrollPage";

const STATUS_TEXT = { done: "Done", attention: "Needs attention", not_started: "Not started" };
const isRequired = (f, form) => (typeof f?.required === "function" ? f.required(form) : Boolean(f?.required));

const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

const SAVE_TEXT = {
  idle: "",
  saving: "Saving draft…",
  saved: "Draft saved",
};

// /employees/new[?draft=<id>]: Create employee in 10 sections (Identity
// first: its documents fill and verify the other tabs), autosaved as a
// server-side draft. Every field is checked with the shared rules: wrong
// characters are blocked while typing, errors show after blur, and all of
// them once Review is opened. "Create employee" is enabled when nothing
// required is missing and nothing is invalid.
export default function CreateEmployeePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const draftParam = params.get("draft");
  const top = useAppHeaderHeight();

  const [form, setForm] = useState(emptyForm);
  const [active, setActive] = useState("identity");
  // Fields left at least once (their errors show); everything once Review is opened.
  const [touched, setTouched] = useState({});
  const [showAll, setShowAll] = useState(false);
  const [files, setFiles] = useState([]);
  const [photo, setPhoto] = useState(null);
  // Certificates and experience letters chosen on the page, by entry uid.
  const [bgFiles, setBgFiles] = useState({});
  const setBgFile = useCallback((uid, file) => setBgFiles((current) => {
    const next = { ...current };
    if (file) next[uid] = file;
    else delete next[uid];
    return next;
  }), []);
  const [loading, setLoading] = useState(Boolean(draftParam));
  const [loadError, setLoadError] = useState("");
  const [drafts, setDrafts] = useState([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [created, setCreated] = useState(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const [today] = useState(istToday);

  // PIN-directory names for the addresses' PINs: accepted in place fields
  // as they are, some with digits (formModel DIRECTORY_PLACE).
  const [placeNames, setPlaceNames] = useState(() => new Set());
  const pinsKey = [form.contact.current.pin, form.contact.permanentSame ? "" : form.contact.permanent.pin]
    .map((pin) => String(pin || "").trim())
    .filter((pin) => /^[1-9]\d{5}$/.test(pin))
    .join(",");
  useEffect(() => {
    if (!pinsKey) return undefined;
    let ignore = false;
    Promise.all(pinsKey.split(",").map((pin) => directoryNamesForPin(pin).catch(() => [])))
      .then((lists) => !ignore && setPlaceNames(new Set(lists.flat())))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [pinsKey]);

  const ctx = useMemo(() => ({ today, files, photo, placeNames }), [today, files, photo, placeNames]);
  const fields = useMemo(() => Object.fromEntries(fieldsFor(form).map((f) => [f.path, f])), [form]);
  const rows = useMemo(() => evaluate(form, { today }), [form, today]);
  const marks = useMemo(() => fieldMarks(form, rows), [form, rows]);
  const problems = useMemo(() => {
    const checks = openChecks(form, { today }).map((item) => ({ ...item, section: fields[item.path]?.section || "identity" }));
    return [...listProblems(form, ctx), ...checks];
  }, [form, ctx, today, fields]);
  const errors = useMemo(() => Object.fromEntries(problems.filter((p) => p.kind !== "check").map((p) => [p.path, p.message])), [problems]);
  const statuses = useMemo(() => Object.fromEntries(SECTIONS.map((section) => [section.key, sectionStatus(form, section.key, ctx)])), [form, ctx]);

  const autosave = useDraftAutosave(form, statuses, {
    enabled: !loading && !loadError && !created && !creating,
    onCreated: (id) => setParams({ draft: id }, { replace: true }),
  });
  const { adopt } = autosave;

  // Open a draft from the URL (once).
  useEffect(() => {
    if (!draftParam || autosave.draftId() === draftParam) return undefined;
    let ignore = false;
    getDraft(draftParam)
      .then((draft) => {
        if (ignore) return;
        const loaded = applyVerified(formFromDraft(draft.data), { today });
        adopt(draft._id, draft.revision, draft.data);
        setForm(loaded);
        setLoading(false);
      })
      .catch((error) => {
        if (ignore) return;
        setLoadError(errMsg(error));
        setLoading(false);
      });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftParam, adopt]);

  // Other drafts to resume (new form only).
  useEffect(() => {
    if (draftParam) return undefined;
    let ignore = false;
    listDrafts()
      .then((items) => !ignore && setDrafts(items))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [draftParam]);

  // Unsaved files or a pending save: ask before leaving the page.
  useEffect(() => {
    const warn = (event) => {
      if (created) return;
      if (files.length || photo || Object.keys(bgFiles).length || autosave.pending()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [files, photo, bgFiles, autosave, created]);

  // Every change HR makes: the field becomes theirs (documents won't
  // overwrite it) and a Verified mark is removed and audited.
  const update = useCallback((path, value) => setForm((current) => applyVerified(editField(current, path, value), { today })), [today]);
  const touch = useCallback((path) => setTouched((current) => (current[path] ? current : { ...current, [path]: true })), []);

  const onRead = useCallback(
    (kind, read) => setForm((current) => applyVerified({ ...current, reads: { ...current.reads, [kind]: read } }, { today })),
    [today]
  );
  const onChoose = useCallback((key, source) => setForm((current) => applyVerified(chooseValue(current, key, source, { today }), { today })), [today]);
  // The IFSC lookup (Bank) stores the branch MICR, which verifies the cheque's.
  const setFormVerified = useCallback((next) => setForm((current) => applyVerified(typeof next === "function" ? next(current) : next, { today })), [today]);

  const bind = (path) => {
    const f = fields[path];
    const shown = showAll || touched[path];
    return {
      id: fieldId(path),
      value: getIn(form, path),
      required: isRequired(f, form),
      input: inputProps(f),
      error: shown ? errors[path] : undefined,
      mark: marks[path],
      onBlur: () => touch(path),
      onChange: (value) => {
        if (path === "identity.aadhaarLast4") {
          update(path, aadhaarFieldValue(cleanInput(f, value)));
          return;
        }
        update(path, cleanInput(f, value));
      },
    };
  };
  const neededIn = (key) => problems.filter((p) => p.section === key && p.kind !== "check" && (showAll || touched[p.path]));

  const index = SECTIONS.findIndex((section) => section.key === active);
  const go = (key) => {
    // Leaving a section shows its errors, including missing required items.
    setTouched((current) => {
      const next = { ...current };
      for (const p of problems) if (p.section === active) next[p.path] = true;
      return next;
    });
    if (key === "review") setShowAll(true);
    setActive(key);
    scrollPage({ top: 0 });
  };

  const submit = async () => {
    setShowAll(true);
    if (problems.some((p) => p.kind !== "check")) return;
    setCreating(true);
    setCreateError(null);
    try {
      const payload = toCreatePayload(form, { draftId: autosave.draftId() });
      const result = await createEmployee(payload, { files, profilePicture: photo, backgroundFiles: backgroundUploads(form.background, bgFiles) });
      setCreated(result);
      setFiles([]);
      setPhoto(null);
      setBgFiles({});
    } catch (error) {
      setCreateError({ message: errMsg(error), errors: error?.response?.data?.errors || null });
    } finally {
      setCreating(false);
    }
  };

  const discard = async () => {
    const id = autosave.draftId();
    if (id) {
      try {
        await deleteDraft(id);
      } catch {
        // already gone
      }
    }
    navigate("/employees");
  };

  if (created) {
    const name = [form.personal.firstName, form.personal.lastName].filter(Boolean).join(" ");
    return (
      <div className="mx-auto max-w-2xl space-y-5 py-6">
        <div className="card space-y-4 p-6">
          <div className="flex items-center gap-3">
            <CircleCheck size={28} className="text-emerald-600" aria-hidden="true" />
            <div>
              <h1 className="text-lg font-semibold text-slate-900">{name || "The employee"} has been created</h1>
              <p className="text-sm text-slate-500">
                Employee ID {created.employee?.employeeId}. They can sign in once they've set a password.
              </p>
            </div>
          </div>
          {created.invite?.token && <InviteLink token={created.invite.token} expiresAt={created.invite.expiresAt} />}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Link to="/employees" className="btn-secondary">
            Back to employees
          </Link>
          <button type="button" className="btn-primary" onClick={() => window.location.assign("/employees/new")}>
            <UserPlus size={16} aria-hidden="true" /> Create another
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <p className="p-6 text-sm text-slate-500" role="status">
        Opening the draft…
      </p>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-xl space-y-3 p-6">
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {loadError}
        </p>
        <Link to="/employees/new" className="btn-secondary">
          Start a new form
        </Link>
      </div>
    );
  }

  const sectionProps = { form, bind, update, setForm: setFormVerified, needed: neededIn(active), today };
  const ready = !problems.some((p) => p.kind !== "check");
  const saveText =
    autosave.state.status === "error" || autosave.state.status === "conflict"
      ? autosave.state.message
      : autosave.state.status === "saved" && autosave.state.at
        ? `Draft saved ${autosave.state.at.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`
        : SAVE_TEXT[autosave.state.status] || "";

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/employees" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Back to employees">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Create employee</h1>
            <p className="text-sm text-slate-500">Saved as a draft as you go. Nothing is created until you press Create employee.</p>
          </div>
        </div>
        {autosave.draftId() &&
          (confirmDiscard ? (
            <div role="group" aria-label="Confirm discarding the draft" className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              <span>Discard this draft? What's been entered will be lost.</span>
              <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setConfirmDiscard(false)}>
                Keep it
              </button>
              <button type="button" className="rounded-md bg-red-600 px-2 py-1 text-xs font-semibold text-white hover:bg-red-700" onClick={discard}>
                Yes, discard
              </button>
            </div>
          ) : (
            <button type="button" className="btn-secondary" onClick={() => setConfirmDiscard(true)}>
              Discard draft
            </button>
          ))}
      </div>

      {!draftParam && drafts.length > 0 && (
        <div className="mb-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
          <p className="font-medium text-slate-800">Continue a draft</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {drafts.slice(0, 8).map((draft) => (
              <li key={draft._id}>
                <button type="button" className="text-indigo-700 hover:underline" onClick={() => setParams({ draft: draft._id })}>
                  {draft.displayName || "Unnamed"}
                  {draft.employeeCode ? ` (${draft.employeeCode})` : ""}
                </button>
                <span className="ml-1 text-xs text-slate-500">{new Date(draft.updatedAt).toLocaleDateString("en-IN")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <nav aria-label="Create employee sections" style={{ top }} className="sticky z-[9] -mx-4 mb-4 border-b border-slate-200 bg-white">
        {/* relative: the tabs' screen-reader labels (absolutely positioned)
            stay inside the scrolling strip instead of widening the page. */}
        <ol className="relative flex overflow-x-auto px-4 [scrollbar-width:none] md:px-6">
          {SECTIONS.map((section, i) => {
            const current = section.key === active;
            return (
              <li key={section.key} className="shrink-0">
                <button
                  type="button"
                  aria-current={current ? "step" : undefined}
                  title={`${section.title}: ${STATUS_TEXT[statuses[section.key]]}`}
                  onClick={() => go(section.key)}
                  className={`flex h-11 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm transition focus:outline-none focus-visible:bg-indigo-50 ${
                    current ? "border-indigo-600 font-semibold text-indigo-700" : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
                  }`}
                >
                  <SectionStatusIcon status={STATUS_ICON[statuses[section.key]]} size={15} />
                  <span className="text-xs text-slate-400">{i + 1}</span>
                  {section.tab}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mx-auto max-w-[1100px] space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">
          {index + 1}. {SECTIONS[index].title}
          {!SECTIONS[index].required && active !== "review" && <span className="ml-2 text-sm font-normal text-slate-500">optional</span>}
        </h2>

        {active === "identity" && <IdentitySection {...sectionProps} rows={rows} onRead={onRead} onChoose={onChoose} photo={photo} setPhoto={setPhoto} />}
        {active === "personal" && <PersonalSection {...sectionProps} />}
        {active === "contact" && <ContactSection {...sectionProps} />}
        {active === "job" && <JobSection {...sectionProps} />}
        {active === "bank" && <BankSection {...sectionProps} />}
        {active === "education" && <EducationSection {...sectionProps} bgFiles={bgFiles} setBgFile={setBgFile} />}
        {active === "experience" && <ExperienceSection {...sectionProps} bgFiles={bgFiles} setBgFile={setBgFile} />}
        {active === "documents" && <DocumentsSection files={files} setFiles={setFiles} needed={neededIn("documents")} />}
        {active === "login" && <LoginSection {...sectionProps} />}
        {active === "review" && (
          <ReviewSection form={form} statuses={statuses} ctx={ctx} problems={problems} onEdit={(key) => setActive(key)} managerName={form.job.managerName} />
        )}

        {createError && (
          <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            <p>{createError.message}</p>
            {createError.errors && (
              <ul className="mt-1 list-disc pl-5">
                {Object.values(createError.errors).map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <footer className="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="text-xs text-slate-500" role="status" aria-live="polite">
            {saveText}
          </p>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" disabled={index === 0} onClick={() => go(SECTIONS[index - 1].key)}>
              <ChevronLeft size={16} aria-hidden="true" /> Previous
            </button>
            {active === "review" ? (
              <button
                type="button"
                className="btn-primary"
                disabled={!ready || creating}
                title={ready ? undefined : "Fix the items listed above first."}
                onClick={submit}
              >
                <UserPlus size={16} aria-hidden="true" /> {creating ? "Creating…" : "Create employee"}
              </button>
            ) : (
              <button type="button" className="btn-primary" onClick={() => go(SECTIONS[index + 1].key)}>
                Next <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
