import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Lock } from "lucide-react";

import Alert from "../../../components/shared/Alert";
import InfoBanner from "../../../components/form/InfoBanner";
import AuditLogDialog from "../components/companyProfile/AuditLogDialog";
import ProfileHeader from "../components/companyProfile/ProfileHeader";
import SectionTabs from "../components/companyProfile/SectionTabs";
import useAppHeaderHeight from "../../../hooks/useAppHeaderHeight";
import SectionPlaceholder from "../components/companyProfile/SectionPlaceholder";
import BasicInfoSection from "../components/companyProfile/sections/BasicInfoSection";
import LegalSection from "../components/companyProfile/sections/LegalSection";
import TaxSection from "../components/companyProfile/sections/TaxSection";
import BankSection from "../components/companyProfile/sections/BankSection";
import PortalSection from "../components/companyProfile/sections/PortalSection";
import SignatorySection from "../components/companyProfile/sections/SignatorySection";
import ContactSection from "../components/companyProfile/sections/ContactSection";
import DocumentsSection from "../components/companyProfile/sections/DocumentsSection";
import SettingsSection from "../components/companyProfile/sections/SettingsSection";
import { COMPANY_SECTIONS, companySectionPath, findSection } from "../config/companySections";
import { getCompany, listCompanies } from "../services/organizationService";
import { errMsg } from "../../../api";
import { scrollPage } from "../../../utils/scrollPage";

// Each section receives:
//   company                       the loaded company (with .profile)
//   setDirty(bool)                tells the shell the form has unsaved edits
//   registerActions({ save, cancel })
//       save():   validates and saves; resolves to the updated company,
//                 or throws to keep the section dirty
//       cancel(): restores the last saved values
//   onCompanyChange(company)      for sections that save per item (bank
//                                 accounts): refreshes header and status icons
const SECTION_COMPONENTS = {
  basic: BasicInfoSection,
  legal: LegalSection,
  tax: TaxSection,
  bank: BankSection,
  portals: PortalSection,
  signatories: SignatorySection,
  contact: ContactSection,
  documents: DocumentsSection,
  settings: SettingsSection,
};

// Sections with their own per-item actions instead of "Save section".
const SELF_SAVING = new Set(["bank", "documents"]);

const UNSAVED_PROMPT = "You have unsaved changes in this section. Leave without saving?";
const TOTAL = String(COMPANY_SECTIONS.length).padStart(2, "0");
const RESTRICTED_NOTE = "Only HR admins can edit; every change is logged.";

export default function CompanyProfile() {
  const { companyId, section: sectionKey } = useParams();
  const navigate = useNavigate();
  const section = findSection(sectionKey);
  const viewKey = `${companyId}/${sectionKey}`;

  const [loaded, setLoaded] = useState({ id: null, company: null, error: "" });
  const [companies, setCompanies] = useState([]);
  // Dirty/notice state is tied to the section it came from, so it resets by
  // itself when the URL changes (including browser back/forward).
  const [dirtyKey, setDirtyKey] = useState(null);
  const [notice, setNotice] = useState({ key: null, msg: null });
  const [saving, setSaving] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const actionsRef = useRef({});
  const headingRef = useRef(null);
  const firstRender = useRef(true);

  // Sticky tabs + section header: their height, so that scrolling to a
  // field (scrollIntoView, focus) stops below them, not underneath.
  const appHeaderHeight = useAppHeaderHeight();
  const [stickyNode, setStickyNode] = useState(null);
  const [stickyHeight, setStickyHeight] = useState(0);

  useEffect(() => {
    if (!stickyNode) return undefined;
    const observer = new ResizeObserver(() => setStickyHeight(stickyNode.getBoundingClientRect().height));
    observer.observe(stickyNode);
    return () => observer.disconnect();
  }, [stickyNode]);

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.scrollPaddingTop;
    root.style.scrollPaddingTop = `${Math.round(appHeaderHeight + stickyHeight + 12)}px`;
    return () => {
      root.style.scrollPaddingTop = previous;
    };
  }, [appHeaderHeight, stickyHeight]);

  const dirty = dirtyKey === viewKey;
  const loading = loaded.id !== companyId;
  const company = loading ? null : loaded.company;

  useEffect(() => {
    let ignore = false;

    getCompany(companyId)
      .then((data) => {
        if (!ignore) setLoaded({ id: companyId, company: data, error: "" });
      })
      .catch((error) => {
        if (!ignore) setLoaded({ id: companyId, company: null, error: errMsg(error) });
      });

    return () => {
      ignore = true;
    };
  }, [companyId]);

  useEffect(() => {
    listCompanies("all")
      .then((response) => setCompanies(response.companies || []))
      .catch(() => setCompanies([]));
  }, []);

  // Browser-level guard for reloads and tab closes.
  useEffect(() => {
    if (!dirty) return undefined;

    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Move focus to the section title after switching sections.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus({ preventScroll: true });
    scrollPage({ top: 0 });
  }, [viewKey]);

  const confirmLeave = useCallback(() => !dirty || window.confirm(UNSAVED_PROMPT), [dirty]);

  // For <Link> clicks inside the shell.
  const guardLink = (event) => {
    if (!confirmLeave()) event.preventDefault();
  };

  const goTo = (path) => {
    if (confirmLeave()) navigate(path);
  };

  // Stable callbacks: sections use them in effects.
  const setDirty = useCallback((value) => setDirtyKey(value ? viewKey : null), [viewKey]);
  const registerActions = useCallback((actions) => {
    actionsRef.current = actions || {};
  }, []);
  const onCompanyChange = useCallback(
    (updated) => {
      if (updated) setLoaded({ id: companyId, company: updated, error: "" });
    },
    [companyId]
  );

  const save = async () => {
    const handler = actionsRef.current.save;
    if (!handler) return;

    try {
      setSaving(true);
      const updated = await handler();
      if (updated) setLoaded({ id: companyId, company: updated, error: "" });
      setDirtyKey(null);
      setNotice({ key: viewKey, msg: { type: "success", text: `${section.title} saved.` } });
    } catch (error) {
      setNotice({ key: viewKey, msg: { type: "error", text: errMsg(error) } });
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    actionsRef.current.cancel?.();
    setDirtyKey(null);
    setNotice({ key: null, msg: null });
  };

  if (!section) {
    return <Navigate replace to={companySectionPath(companyId)} />;
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-[1360px] py-16 text-center text-sm text-slate-500" role="status">
        Loading company profile…
      </div>
    );
  }

  if (!company) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-16 text-center">
        <Alert msg={{ type: "error", text: loaded.error || "Company not found." }} />
        <Link to="/organization/company" className="btn-secondary">
          <ArrowLeft size={16} aria-hidden="true" /> All companies
        </Link>
      </div>
    );
  }

  const previous = COMPANY_SECTIONS[section.index - 1];
  const next = COMPANY_SECTIONS[section.index + 1];
  const SectionBody = SECTION_COMPONENTS[section.key];
  const canSave = dirty && !saving && Boolean(SectionBody);
  const sectionIssues = company.profile?.sections?.[section.key]?.issues || [];

  return (
    <>
      <ProfileHeader
        company={company}
        companies={companies}
        onSwitch={(id) => goTo(companySectionPath(id, section.key))}
        onBackClick={guardLink}
        onAuditClick={() => setAuditOpen(true)}
      />

      {auditOpen && <AuditLogDialog companyId={companyId} onClose={() => setAuditOpen(false)} />}

      {/* Tabs and the section header stick together below the app bar, so
          Save/Cancel stay visible while scrolling. */}
      <div ref={setStickyNode} style={{ top: appHeaderHeight }} className="cp-compact sticky z-[9] -mx-4 mb-4">
        <SectionTabs
          companyId={companyId}
          activeKey={section.key}
          statuses={company.profile?.sections}
          onNavigate={guardLink}
          sticky={false}
          className=""
        />

        <div className="border-b border-slate-200 bg-slate-50/95 backdrop-blur">
          <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 md:px-6">
            <div className="min-w-0 flex-1 basis-[320px]">
              <h2
                id="company-section-title"
                ref={headingRef}
                tabIndex={-1}
                className="flex flex-wrap items-baseline gap-x-3 text-lg font-semibold text-slate-900 focus:outline-none"
              >
                {section.title}
                <span className="font-mono text-xs font-medium text-indigo-600">
                  <span className="sr-only">Section </span>
                  {section.number}
                  <span aria-hidden="true"> / </span>
                  <span className="sr-only"> of </span>
                  {TOTAL}
                </span>
              </h2>
              <p className="text-[13px] leading-5 text-slate-500">
                {section.description}{" "}
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-slate-500">
                  <Lock size={12} aria-hidden="true" className="text-slate-400" />
                  {RESTRICTED_NOTE}
                </span>
              </p>
            </div>

            {!SELF_SAVING.has(section.key) && (
              <div className="flex shrink-0 gap-2">
                <button type="button" className="btn-secondary" onClick={cancel} disabled={!dirty || saving}>
                  Cancel
                </button>
                <button type="button" className="btn-primary" onClick={save} disabled={!canSave}>
                  {saving ? "Saving…" : "Save section"}
                </button>
              </div>
            )}
          </div>

          {/* Save result next to the Save button, visible at any scroll position. */}
          {notice.key === viewKey && notice.msg?.text && (
            <div className="mx-auto max-w-[1360px] px-4 pb-2 md:px-6">
              <Alert msg={notice.msg} />
            </div>
          )}
        </div>
      </div>

      <div className="cp-compact mx-auto max-w-[1360px]">
        <section aria-labelledby="company-section-title" className="min-w-0 space-y-6">

          {SectionBody && sectionIssues.length > 0 && (
            <InfoBanner variant="warning" title="Needs attention">
              <ul className="list-disc pl-4">
                {sectionIssues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </InfoBanner>
          )}

          {SectionBody ? (
            <SectionBody
              key={viewKey}
              company={company}
              setDirty={setDirty}
              registerActions={registerActions}
              onCompanyChange={onCompanyChange}
            />
          ) : (
            <SectionPlaceholder section={section} summary={company.profile?.sections?.[section.key]} />
          )}

          <nav aria-label="Section pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
            {previous ? (
              <Link to={companySectionPath(companyId, previous.key)} onClick={guardLink} className="btn-secondary h-10">
                <ArrowLeft size={16} aria-hidden="true" />
                Previous
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link to={companySectionPath(companyId, next.key)} onClick={guardLink} className="btn-secondary h-10">
                Next: {next.title}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </nav>
        </section>
      </div>
    </>
  );
}
