import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Plus, Search } from "lucide-react";

import ChipFilter from "../../../components/form/ChipFilter";
import DataTable from "../../../components/form/DataTable";
import StatusBadge from "../../../components/shared/StatusBadge";
import Alert from "../../../components/shared/Alert";
import CompanyLogo from "../components/companyProfile/CompanyLogo";
import CompletenessBar from "../components/companyProfile/CompletenessBar";
import AddCompanyDialog from "../components/companyProfile/AddCompanyDialog";
import { ENTITY_TYPES, companyStatusBadge, labelOf } from "../config/companyOptions";
import { companySectionPath } from "../config/companySections";
import { listCompanies } from "../services/organizationService";
import { errMsg } from "../../../api";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

const formatDate = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value))
    : "—";

export default function CompanyList() {
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState("all");
  const [result, setResult] = useState({ filter: null, companies: [], error: "" });
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);

  const loading = result.filter !== statusFilter;

  useEffect(() => {
    let ignore = false;

    listCompanies(statusFilter)
      .then((response) => {
        if (!ignore) setResult({ filter: statusFilter, companies: response.companies || [], error: "" });
      })
      .catch((error) => {
        if (!ignore) setResult({ filter: statusFilter, companies: [], error: errMsg(error) });
      });

    return () => {
      ignore = true;
    };
  }, [statusFilter]);

  const companies = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return result.companies;

    return result.companies.filter((company) =>
      [company.name, company.legalName, company.code, company.registrationNumber]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(term))
    );
  }, [result.companies, search]);

  const columns = [
    {
      key: "name",
      header: "Company",
      render: (company) => (
        <div className="flex items-center gap-3">
          <CompanyLogo name={company.name} logo={company.logo} size="sm" />
          <div className="min-w-0">
            <Link
              to={companySectionPath(company._id)}
              className="font-medium text-slate-900 hover:text-indigo-700 hover:underline"
            >
              {company.name}
            </Link>
            {company.legalName && <p className="text-xs text-slate-500">{company.legalName}</p>}
          </div>
        </div>
      ),
    },
    {
      key: "entityType",
      header: "Type of entity",
      render: (company) => labelOf(ENTITY_TYPES, company.entityType) || <span className="text-slate-400">Not set</span>,
    },
    {
      key: "companyStatus",
      header: "Status",
      render: (company) => <StatusBadge {...companyStatusBadge(company.companyStatus)} />,
    },
    {
      key: "completeness",
      header: "Profile",
      render: (company) => (
        <CompletenessBar compact value={company.profile?.completeness ?? 0} label={`${company.name} profile completeness`} />
      ),
    },
    {
      key: "updatedAt",
      header: "Updated",
      render: (company) => formatDate(company.updatedAt),
    },
    {
      key: "open",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      render: (company) => (
        <Link
          to={companySectionPath(company._id)}
          className="inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline"
          aria-label={`Open ${company.name} profile`}
        >
          Open <ArrowRight size={14} aria-hidden="true" />
        </Link>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Company Profile</h1>
          <p className="mt-1 text-sm text-slate-500">
            Legal identity, registrations, bank accounts and documents for each company you run payroll for.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden="true" />
          Add company
        </button>
      </div>

      <Alert msg={result.error ? { type: "error", text: result.error } : null} />

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4">
          <div className="relative min-w-[220px] flex-1">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <label htmlFor="company-search" className="sr-only">
              Search companies
            </label>
            <input
              id="company-search"
              type="search"
              className="field-control pl-9"
              placeholder="Search by name or registration number"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <ChipFilter label="Filter by status" options={STATUS_FILTERS} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <DataTable
          caption="Companies"
          columns={columns}
          rows={companies}
          loading={loading}
          emptyMessage={
            search ? "No companies match your search." : "No companies yet. Add one to start building its profile."
          }
        />
      </div>

      {adding && (
        <AddCompanyDialog
          onClose={() => setAdding(false)}
          onCreated={(company) => navigate(companySectionPath(company._id))}
        />
      )}
    </div>
  );
}
