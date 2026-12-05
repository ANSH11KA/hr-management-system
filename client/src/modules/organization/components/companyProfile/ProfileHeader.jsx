import { ArrowLeft, History } from "lucide-react";
import { Link } from "react-router-dom";

import StatusBadge from "../../../../components/shared/StatusBadge";
import CompanyLogo from "./CompanyLogo";
import CompletenessBar from "./CompletenessBar";
import useCompanyDocumentUrl from "../../hooks/useCompanyDocumentUrl";
import {
  companyStatusBadge,
  entityShortLabel,
  labelOf,
  ENTITY_TYPES,
  registrationLabel,
} from "../../config/companyOptions";

const formatDate = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value))
    : "";

export default function ProfileHeader({ company, companies = [], onSwitch, onBackClick, onAuditClick }) {
  const logoUrl = useCompanyDocumentUrl(company._id, company.logoDocument?._id);
  const regLabel = registrationLabel(company.entityType, company.registrationProofOption);
  const updatedOn = formatDate(company.updatedAt);
  const updatedBy = company.updatedBy?.name;
  const switcherOptions = companies.some((item) => item._id === company._id)
    ? companies
    : [company, ...companies];

  const updatedText = updatedOn ? `Last updated ${updatedOn}${updatedBy ? ` by ${updatedBy}` : ""}` : "";

  // One ~52px row: back, logo, name, badges, (CIN on wide screens),
  // completeness, company switcher, Audit log. Wraps on narrow screens.
  return (
    <header className="-mx-4 -mt-4 border-b border-slate-200 bg-white px-4 py-2 md:-mx-6 md:-mt-6 md:px-6">
      <div className="mx-auto flex min-h-9 max-w-[1360px] flex-wrap items-center gap-x-3 gap-y-2">
        <Link
          to="/organization/company"
          onClick={onBackClick}
          title="All companies"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
        >
          <ArrowLeft size={18} aria-hidden="true" />
          <span className="sr-only">All companies</span>
        </Link>

        <CompanyLogo name={company.name} logo={logoUrl || company.logo} size="xs" />

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h1 className="min-w-0 truncate text-lg font-bold tracking-tight text-slate-900" title={company.name}>
            {company.name}
          </h1>
          {company.entityType ? (
            <span className="badge badge-info shrink-0" title={labelOf(ENTITY_TYPES, company.entityType)}>
              {entityShortLabel(company.entityType)}
            </span>
          ) : (
            <span className="badge badge-neutral shrink-0">Entity type not set</span>
          )}
          <span className="shrink-0">
            <StatusBadge {...companyStatusBadge(company.companyStatus)} />
          </span>
          {/* Only on very wide screens: the company name gets the room first. */}
          <span className="hidden min-w-0 truncate text-xs text-slate-500 2xl:inline" title={updatedText || undefined}>
            {regLabel} <span className="font-mono text-slate-700">{company.registrationNumber || "—"}</span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
          <span aria-hidden="true">Profile</span>
          <CompletenessBar value={company.profile?.completeness ?? 0} compact />
        </div>

        <label htmlFor="company-switcher" className="sr-only">
          Switch company
        </label>
        <select
          id="company-switcher"
          className="h-8 max-w-[200px] shrink-0 py-0"
          value={company._id}
          onChange={(event) => onSwitch(event.target.value)}
        >
          {switcherOptions.map((item) => (
            <option key={item._id} value={item._id}>
              {item.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="btn-secondary h-8 shrink-0 px-3 py-0"
          onClick={onAuditClick}
          disabled={!onAuditClick}
          title={updatedText || undefined}
        >
          <History size={15} aria-hidden="true" />
          Audit log
          {updatedText && <span className="sr-only">. {updatedText}</span>}
        </button>
      </div>
    </header>
  );
}
