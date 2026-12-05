import { Lock } from "lucide-react";
import { Link } from "react-router-dom";

import SectionStatusIcon from "./SectionStatusIcon";
import { COMPANY_SECTIONS, companySectionPath } from "../../config/companySections";

export default function SectionNav({ companyId, activeKey, statuses = {}, onNavigate }) {
  return (
    <aside className="w-full space-y-4 md:w-[272px] md:shrink-0">
      <nav aria-label="Company profile sections" className="card p-2">
        <ol className="space-y-0.5">
          {COMPANY_SECTIONS.map((section) => {
            const active = section.key === activeKey;
            const to = companySectionPath(companyId, section.key);

            return (
              <li key={section.key}>
                <Link
                  to={to}
                  aria-current={active ? "page" : undefined}
                  onClick={(event) => onNavigate(event, to)}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 ${
                    active
                      ? "bg-indigo-50 font-semibold text-indigo-700"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span className={`font-mono text-xs ${active ? "text-indigo-500" : "text-slate-400"}`}>
                    {section.number}
                  </span>
                  <span className="flex-1">{section.title}</span>
                  <SectionStatusIcon status={statuses[section.key]?.status} />
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="card flex gap-3 p-4 text-xs leading-relaxed text-slate-600">
        <Lock size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-400" />
        <div>
          <p className="mb-0.5 text-sm font-semibold text-slate-800">Restricted section</p>
          Only HR admins with Company Profile access can see this page. Bank and portal
          changes need approval from a second person.
        </div>
      </div>
    </aside>
  );
}
