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

  return (
    <header className="-mx-4 -mt-4 border-b border-slate-200 bg-white px-4 py-3 md:-mx-6 md:-mt-6 md:px-6">
      <div className="mx-auto max-w-[1360px] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/organization/company"
            onClick={onBackClick}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-indigo-700"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            All companies
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="company-switcher" className="sr-only">
              Switch company
            </label>
            <select
              id="company-switcher"
              className="h-9 max-w-[260px] py-0"
              value={company._id}
              onChange={(event) => onSwitch(event.target.value)}
            >
              {switcherOptions.map((item) => (
                <option key={item._id} value={item._id}>
                  {item.name}
                </option>
              ))}
            </select>

            <button type="button" className="btn-secondary h-9 py-0" onClick={onAuditClick} disabled={!onAuditClick}>
              <History size={16} aria-hidden="true" />
              Audit log
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
          <div className="flex min-w-0 flex-1 basis-[420px] items-center gap-3">
            <CompanyLogo name={company.name} logo={logoUrl || company.logo} size="header" />

            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-bold tracking-tight text-slate-900">
                  {company.name}
                </h1>
                {company.entityType ? (
                  <span className="badge badge-info" title={labelOf(ENTITY_TYPES, company.entityType)}>
                    {entityShortLabel(company.entityType)}
                  </span>
                ) : (
                  <span className="badge badge-neutral">Entity type not set</span>
                )}
                <StatusBadge {...companyStatusBadge(company.companyStatus)} />
              </div>

              <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-slate-500">
                <span>{regLabel}</span>
                <span className="font-mono text-slate-800">{company.registrationNumber || "—"}</span>
                {updatedOn && (
                  <span className="text-xs">
                    <span aria-hidden="true">· </span>
                    Updated {updatedOn}
                    {updatedBy ? ` by ${updatedBy}` : ""}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="w-full max-w-[320px] flex-none">
            <CompletenessBar value={company.profile?.completeness ?? 0} />
          </div>
        </div>
      </div>
    </header>
  );
}
