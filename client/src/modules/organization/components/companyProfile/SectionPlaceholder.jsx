import InfoBanner from "../../../../components/form/InfoBanner";
import StatusBadge from "../../../../components/shared/StatusBadge";
import { FIELD_LABELS, SECTION_STATUS_LABELS } from "../../config/companySections";

// Stand-in for sections that are not built yet. Shows what the server
// already reports for the section so the status rules can be checked.
const BUILD_STEP = { basic: 3, legal: 3, tax: 3 };

export default function SectionPlaceholder({ section, summary }) {
  const step = BUILD_STEP[section.key] || 4;
  const status = summary?.status || "not_started";

  return (
    <div className="card space-y-3 p-6">
      <InfoBanner title={`The ${section.title} form is built in step ${step}.`}>
        This page shell, the section navigation and the save controls are ready. The fields
        for this section come next.
      </InfoBanner>

      <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(200px,100%),1fr))] gap-x-6 gap-y-4 text-sm">
        <div>
          <dt className="text-xs font-medium text-slate-500">Section status</dt>
          <dd className="mt-1">
            <StatusBadge value={status} label={SECTION_STATUS_LABELS[status]} />
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Required fields filled</dt>
          <dd className="mt-1 font-mono text-slate-800">
            {summary?.total ? `${summary.filled} of ${summary.total}` : "None required"}
          </dd>
        </div>
      </dl>

      {summary?.missing?.length > 0 && (
        <div className="text-sm">
          <p className="text-xs font-medium text-slate-500">Still missing</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {summary.missing.map((field) => (
              <li key={field} className="badge badge-neutral">
                {FIELD_LABELS[field] || field}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
