// Payroll: runs, carry-overs, TDS, salaries, structures, components,
// statutory rules and settings, per company. Tabs follow the user's
// permissions (payroll.manage, payroll.approve, salary.read, salary.manage).
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Wallet } from "lucide-react";

import { useAuth } from "../../hooks/useAuth";
import { payrollApi } from "./payrollApi";
import { has } from "./payrollFormat";
import { Loading, Notice } from "./payrollUi";
import { errorNotice, inputClass } from "./payrollStyles";
import RunsTab from "./components/RunsTab";
import CarryOversTab from "./components/CarryOversTab";
import TdsTab from "./components/TdsTab";
import SalariesTab from "./components/SalariesTab";
import StructuresTab from "./components/StructuresTab";
import ComponentsTab from "./components/ComponentsTab";
import StatutoryTab from "./components/StatutoryTab";
import SettingsTab from "./components/SettingsTab";
import OldStructuresTab from "./components/OldStructuresTab";

const SETUP = ["salary.read", "salary.manage", "payroll.manage", "payroll.approve"];

const TABS = [
  { key: "runs", label: "Payroll runs", perms: ["payroll.manage", "payroll.approve"], Component: RunsTab },
  { key: "carry-overs", label: "Carry-overs", perms: ["payroll.manage", "payroll.approve"], Component: CarryOversTab },
  { key: "tds", label: "TDS", perms: ["payroll.manage"], Component: TdsTab },
  { key: "salaries", label: "Salaries", perms: ["salary.read"], Component: SalariesTab },
  { key: "structures", label: "Salary structures", perms: SETUP, Component: StructuresTab },
  { key: "components", label: "Components", perms: SETUP, Component: ComponentsTab },
  { key: "statutory", label: "Statutory rules", perms: SETUP, Component: StatutoryTab },
  { key: "settings", label: "Settings", perms: ["payroll.manage"], Component: SettingsTab },
  { key: "old", label: "Old records", perms: ["salary.read"], Component: OldStructuresTab },
];

export default function PayrollPage() {
  const { user } = useAuth() || {};
  const [params, setParams] = useSearchParams();
  const [companies, setCompanies] = useState(null);
  const [notice, setNotice] = useState(null);

  const tabs = useMemo(() => TABS.filter((tab) => has(user, ...tab.perms)), [user]);
  const runFromLink = params.get("run");
  const active = tabs.find((tab) => tab.key === (params.get("tab") || (runFromLink ? "runs" : ""))) || tabs[0];
  const companyId = params.get("company") || companies?.[0]?._id || "";

  useEffect(() => {
    let live = true;
    payrollApi
      .companies()
      .then((out) => live && setCompanies(out.companies || []))
      .catch((error) => live && setNotice(errorNotice(error, "Unable to load companies.")));
    return () => {
      live = false;
    };
  }, []);

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "run") next.delete("run");
    setParams(next, { replace: true });
  };

  if (!tabs.length) return <Notice notice={{ kind: "info", text: "You have no payroll permissions." }} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-100 text-indigo-600">
            <Wallet size={23} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-800">Payroll</h1>
            <p className="text-sm text-slate-500">Salaries, monthly runs, statutory rules and reports.</p>
          </div>
        </div>
        {companies?.length > 0 && !["statutory", "old"].includes(active.key) && (
          <select value={companyId} onChange={(e) => setParam("company", e.target.value)} className={`${inputClass} sm:w-64`} aria-label="Company">
            {companies.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <nav className="flex gap-1 overflow-x-auto border-b border-slate-200" aria-label="Payroll sections">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setParam("tab", tab.key)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${tab.key === active.key ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      {companies === null && !notice ? (
        <Loading />
      ) : !["statutory", "old"].includes(active.key) && !companyId ? (
        <Notice notice={{ kind: "info", text: "No active company. Add one in Organization first." }} />
      ) : (
        <active.Component key={`${active.key}-${companyId}`} companyId={companyId} user={user} initialRunId={runFromLink} />
      )}
    </div>
  );
}
