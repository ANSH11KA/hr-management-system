import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, List, Pencil, Plus, Trash2, X } from "lucide-react";

import api, { errMsg } from "../api";
import Alert from "../components/shared/Alert";
import StatusBadge from "../components/shared/StatusBadge";
import DataTable from "../components/form/DataTable";
import FormField, { FieldGrid } from "../components/form/FormField";
import InfoBanner from "../components/form/InfoBanner";
import HolidayCalendar from "../components/holidays/HolidayCalendar";
import { GST_STATE_CODES } from "../modules/organization/utils/companyValidators.js";
import { listCompanies } from "../modules/organization/services/organizationService";
import { listLocations } from "../modules/organization/services/locationService";

// Holidays. HR (holiday.manage) adds a holiday for one or several companies
// at once (one record per company, sharing a group), optionally limited to
// states (matched to each employee's Location state) or, for one company,
// to some of its locations. A company that already has a clashing holiday
// that day is skipped, and the page says which. Edit and delete on a
// grouped holiday ask: only one company, or the whole group. Everyone else
// sees the holidays that apply to them, and chooses optional ones up to
// their company's yearly quota; HR do the same under "My holidays". A list
// or a calendar of the year.

const TYPES = ["Company", "National", "State", "Festival", "Optional", "Other"];
const COMPANY_NOUN = { one: "company", many: "companies" };

// State names for the "applies to" chips (GST state list, without the
// non-state codes).
const STATES = [...new Set(Object.values(GST_STATE_CODES))]
  .filter((name) => !["Other Territory", "Centre Jurisdiction"].includes(name))
  .sort();

const emptyForm = (companyIds = []) => ({
  name: "",
  date: "",
  type: "Company",
  companyIds,
  states: [],
  locations: [],
  description: "",
  isActive: true,
});

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date()
  );

const formatDate = (value) => {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
};

const weekday = (value) => {
  const [y, m, d] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};

const plural = (count, noun = COMPANY_NOUN) => `${count} ${count === 1 ? noun.one : noun.many}`;

// A row's companies (grouped list), or its one company (older answers).
const rowCompanies = (item) =>
  item.companies?.length
    ? item.companies
    : item.company
      ? [{ _id: item.company._id || item.company, name: item.company.name || "", holidayId: item._id }]
      : [];

function CompanyChips({ companies }) {
  if (!companies.length) return <span className="text-amber-700">Not set</span>;
  return (
    <ul className="flex max-w-[18rem] flex-wrap gap-1" aria-label="Companies">
      {companies.map((company) => (
        <li key={company.holidayId || company._id} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
          {company.name || "Unnamed company"}
        </li>
      ))}
    </ul>
  );
}

// Asks whether an edit or delete applies to one company of a group or to
// all of them; for one company, which. A modal dialog: focus starts on the
// first choice, Escape cancels.
function ScopeDialog({ action, item, onChoose, onCancel }) {
  const companies = rowCompanies(item);
  const [scope, setScope] = useState("group");
  const [holidayId, setHolidayId] = useState(companies[0]?.holidayId || item._id);
  const firstRef = useRef(null);
  const verb = action === "delete" ? "Delete" : "Edit";

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="holiday-scope-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
      >
        <h2 id="holiday-scope-title" className="text-base font-semibold text-slate-900">
          {verb} {item.name}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {formatDate(item.date)} is a holiday for {plural(companies.length)} in this group.
        </p>
        <fieldset className="mt-4 space-y-3">
          <legend className="sr-only">Which companies</legend>
          <label className="flex items-start gap-2 text-sm text-slate-800">
            <input ref={firstRef} type="radio" name="holiday-scope" className="mt-0.5" checked={scope === "group"} onChange={() => setScope("group")} />
            <span>
              All {companies.length} companies in this group
              <span className="block text-xs text-slate-500">{companies.map((company) => company.name).join(", ")}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-800">
            <input type="radio" name="holiday-scope" className="mt-0.5" checked={scope === "one"} onChange={() => setScope("one")} />
            <span className="flex-1">
              Only this company
              {action === "edit" && (
                <span className="block text-xs text-slate-500">It leaves the group and keeps its own details from then on.</span>
              )}
              <select
                aria-label="Company"
                className="field-control mt-2 h-9 text-sm"
                value={holidayId}
                disabled={scope !== "one"}
                onChange={(event) => setHolidayId(event.target.value)}
              >
                {companies.map((company) => (
                  <option key={company.holidayId} value={company.holidayId}>
                    {company.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </fieldset>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-secondary h-10" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={action === "delete" ? "btn-primary h-10 bg-red-600 hover:bg-red-700" : "btn-primary h-10"}
            onClick={() => onChoose(scope, scope === "group" ? item._id : holidayId)}
          >
            {scope === "group" ? `${verb} all ${companies.length}` : `${verb} for this company`}
          </button>
        </div>
      </div>
    </div>
  );
}

// What a create did: the companies that got the holiday and the ones that
// were skipped, with why.
function CreateResult({ result, onClose }) {
  const created = result.created ? rowCompanies(result.created) : [];
  return (
    <section
      className={`rounded-xl border p-4 text-sm ${created.length ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}
      aria-labelledby="holiday-result-title"
      role="status"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="holiday-result-title" className="font-semibold text-slate-900">
          {result.name}: {created.length ? `added for ${plural(created.length)}` : "not added"}
          {result.skipped.length ? `, skipped ${result.skipped.length}` : ""}
        </h2>
        <button type="button" className="rounded p-1 text-slate-500 hover:bg-white/60" aria-label="Dismiss" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {created.length > 0 && (
        <p className="mt-2 text-slate-700">
          <span className="font-medium">Added:</span> {created.map((company) => company.name).join(", ")}
        </p>
      )}
      {result.skipped.length > 0 && (
        <div className="mt-2">
          <p className="font-medium text-amber-800">Skipped (nothing changed for these):</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-amber-900">
            {result.skipped.map((item) => (
              <li key={item.company._id}>
                {item.company.name || "A company"} {item.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export default function Holidays() {
  const [year, setYear] = useState(() => Number(todayIst().slice(0, 4)));
  const [companyFilter, setCompanyFilter] = useState("");
  const [data, setData] = useState(null); // { canManage, items, state }
  const [loadedKey, setLoadedKey] = useState(null);
  const [reload, setReload] = useState(0);
  const [companies, setCompanies] = useState([]);
  const [msg, setMsg] = useState(null);
  const [result, setResult] = useState(null); // last create: { name, created, skipped }

  // Editor: null (closed), or { id?, scope?, groupCompanies?, values, errors }
  const [editor, setEditor] = useState(null);
  // Edit or delete of a grouped holiday waiting for "one or all": { action, item }
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState(false);

  // "list" | "calendar"
  const [view, setView] = useState("list");
  // A holiday manager looking at their own holidays (to choose optional ones).
  const [mine, setMine] = useState(false);
  // Locations of the one company the editor is for: { company, options }.
  const [locationOptions, setLocationOptions] = useState({ company: "", options: [] });

  const key = `${year}|${companyFilter}|${mine}|${reload}`;
  const loading = loadedKey !== key;
  const isHolidayManager = Boolean(data?.canManage);
  const canManage = isHolidayManager && !mine;
  const today = todayIst();

  useEffect(() => {
    let ignore = false;
    const params = { year, ...(companyFilter && !mine ? { company: companyFilter } : {}), ...(mine ? { view: "mine" } : {}) };
    api
      .get("/holidays", { params })
      .then((response) => !ignore && setData(response.data))
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }))
      .finally(() => !ignore && setLoadedKey(key));
    return () => {
      ignore = true;
    };
  }, [year, companyFilter, mine, key]);

  // Companies for the filter and the form (holiday managers only).
  useEffect(() => {
    if (!canManage) return undefined;
    let ignore = false;
    listCompanies("all")
      .then((response) => !ignore && setCompanies(response.companies || []))
      .catch(() => !ignore && setCompanies([]));
    return () => {
      ignore = true;
    };
  }, [canManage]);

  const items = useMemo(() => data?.items || [], [data]);
  // An optional holiday is a day off only once chosen (in one's own view).
  const nextHoliday = items.find(
    (item) => item.isActive !== false && item.date >= today && (canManage || item.type !== "Optional" || item.chosen)
  );
  const hasOptional = items.some((item) => item.type === "Optional");
  const quota = data?.optional || { quota: 0, used: 0 };
  const companyOptions = companies.map((company) => ({ value: company._id, label: company.name }));
  // Only active companies can be picked (the server checks too).
  const activeCompanies = companies.filter((company) => company.isActive !== false);
  const pickable = activeCompanies.map((company) => ({ value: company._id, label: company.name }));
  const singleCompany = activeCompanies.length === 1 ? [activeCompanies[0]._id] : [];

  const openNew = () => {
    const filtered = activeCompanies.some((company) => company._id === companyFilter) ? [companyFilter] : singleCompany;
    setEditor({ values: emptyForm(filtered), errors: {} });
  };

  const valuesOf = (item) => ({
    name: item.name,
    date: item.date,
    type: item.type || "Company",
    states: item.states || [],
    locations: (item.locations || []).map((location) => String(location?._id || location)),
    description: item.description || "",
    isActive: item.isActive !== false,
  });

  // scope "group": every company of the row; "one": the record holidayId.
  const openEdit = (item, scope = "one", holidayId = item._id) => {
    const companiesOfRow = rowCompanies(item);
    const one = companiesOfRow.find((company) => String(company.holidayId) === String(holidayId)) || companiesOfRow[0];
    setResult(null);
    setEditor({
      id: holidayId,
      scope,
      groupCompanies: scope === "group" ? companiesOfRow : null,
      values: { ...valuesOf(item), ...(scope === "one" ? { company: one?._id || "" } : {}) },
      errors: {},
    });
  };

  const startEdit = (item) => (rowCompanies(item).length > 1 ? setAsking({ action: "edit", item }) : openEdit(item));
  const startDelete = (item) => {
    if (rowCompanies(item).length > 1) return setAsking({ action: "delete", item });
    if (!window.confirm(`Delete ${item.name} (${formatDate(item.date)})?`)) return undefined;
    return remove(item, "one", item._id);
  };

  const setValue = (name, value) =>
    setEditor((current) => ({
      ...current,
      values: { ...current.values, [name]: value },
      errors: { ...current.errors, [name]: undefined },
    }));

  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!editor.id && !editor.values.companyIds.length) {
      setEditor((current) => ({ ...current, errors: { ...current.errors, companyIds: "Select at least one company." } }));
      return;
    }
    setBusy(true);
    setMsg(null);
    setResult(null);
    const savedYear = Number(editor.values.date.slice(0, 4));
    try {
      if (editor.id) {
        await api.put(`/holidays/${editor.id}`, editor.values, { params: { scope: editor.scope || "one" } });
        setMsg({
          type: "success",
          text:
            editor.scope === "group"
              ? `${editor.values.name} updated for ${plural(editor.groupCompanies.length)}.`
              : `${editor.values.name} updated.`,
        });
      } else {
        const response = await api.post("/holidays", editor.values);
        setResult({ name: editor.values.name, created: response.data.created, skipped: response.data.skipped || [] });
      }
      setEditor(null);
      if (savedYear && savedYear !== year) setYear(savedYear);
      setReload((value) => value + 1);
    } catch (error) {
      const data = error.response?.data;
      // Every company skipped: nothing was created; say which and why.
      if (error.response?.status === 409 && Array.isArray(data?.skipped)) {
        setResult({ name: editor.values.name, created: null, skipped: data.skipped });
      } else {
        if (data?.fields) setEditor((current) => ({ ...current, errors: data.fields }));
        setMsg({ type: "error", text: errMsg(error) });
      }
    } finally {
      setBusy(false);
    }
  };

  // The one company whose locations the editor can offer, or "".
  const locationCompany = !editor
    ? ""
    : !editor.id
      ? editor.values.companyIds.length === 1
        ? editor.values.companyIds[0]
        : ""
      : editor.scope === "group"
        ? editor.groupCompanies?.length === 1
          ? String(editor.groupCompanies[0]._id)
          : ""
        : editor.values.company || "";

  useEffect(() => {
    if (!locationCompany || locationOptions.company === locationCompany) return undefined;
    let ignore = false;
    listLocations({ company: locationCompany, status: "active" })
      .then((items) => {
        if (!ignore) setLocationOptions({ company: locationCompany, options: items.map((item) => ({ value: String(item._id), label: item.name })) });
      })
      .catch(() => !ignore && setLocationOptions({ company: locationCompany, options: [] }));
    return () => {
      ignore = true;
    };
  }, [locationCompany, locationOptions.company]);

  // Choose or withdraw one's own optional holiday.
  const toggleChoice = async (item) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      if (item.chosen) {
        await api.delete(`/holidays/${item._id}/choose`);
        setMsg({ type: "success", text: `${item.name} withdrawn; it is a working day for you again.` });
      } else {
        await api.post(`/holidays/${item._id}/choose`);
        setMsg({ type: "success", text: `${item.name} (${formatDate(item.date)}) is now a holiday for you.` });
      }
      setReload((value) => value + 1);
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item, scope, holidayId) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    setResult(null);
    try {
      const response = await api.delete(`/holidays/${holidayId}`, { params: { scope } });
      const count = response.data?.deletedCount || 1;
      const company = rowCompanies(item).find((entry) => String(entry.holidayId) === String(holidayId));
      setMsg({
        type: "success",
        text:
          scope === "group"
            ? `${item.name} deleted for ${plural(count)}.`
            : `${item.name} deleted${company?.name && rowCompanies(item).length > 1 ? ` for ${company.name}` : ""}.`,
      });
      setReload((value) => value + 1);
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: "date",
      header: "Date",
      render: (item) => (
        <div>
          <p className="font-medium text-slate-900">{formatDate(item.date)}</p>
          <p className="text-xs text-slate-500">{weekday(item.date)}</p>
        </div>
      ),
    },
    {
      key: "name",
      header: "Holiday",
      render: (item) => (
        <div className="max-w-xs whitespace-normal">
          <p className="font-medium text-slate-900">
            {item.name}
            {item._id === nextHoliday?._id && (
              <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">Next</span>
            )}
          </p>
          {item.description && <p className="text-xs text-slate-500">{item.description}</p>}
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (item) =>
        item.type === "Optional" && !canManage ? (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
            Optional{item.chosen ? " · chosen" : ""}
          </span>
        ) : (
          item.type || "Company"
        ),
    },
    ...(canManage ? [{ key: "company", header: "Companies", render: (item) => <CompanyChips companies={rowCompanies(item)} /> }] : []),
    {
      key: "states",
      header: "Applies to",
      render: (item) => {
        const limits = [...(item.states || []), ...(item.locations || []).map((location) => location?.name).filter(Boolean)];
        return limits.length ? (
          <span className="block max-w-[16rem] whitespace-normal text-slate-700">{limits.join(", ")}</span>
        ) : (
          <span className="text-slate-500">All locations</span>
        );
      },
    },
    ...(!canManage && hasOptional
      ? [
          {
            key: "choice",
            header: "Your choice",
            render: (item) => {
              if (item.type !== "Optional") return <span className="text-slate-400">—</span>;
              const passed = item.chosen ? item.date <= today : item.date < today;
              if (passed) return <span className="text-slate-500">{item.chosen ? "Taken" : "Not taken"}</span>;
              const full = !item.chosen && quota.used >= quota.quota;
              return (
                <button
                  type="button"
                  className={item.chosen ? "btn-secondary h-9 text-sm" : "btn-primary h-9 text-sm"}
                  onClick={() => toggleChoice(item)}
                  disabled={busy || full}
                  title={full ? "You have used this year's optional holidays." : undefined}
                >
                  {item.chosen ? "Withdraw" : "Take this day off"}
                </button>
              );
            },
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            key: "status",
            header: "Status",
            render: (item) =>
              item.isActive === false ? (
                <StatusBadge value="inactive" label="Inactive" tone="neutral" />
              ) : (
                <StatusBadge value="active" label="Active" tone="ok" />
              ),
          },
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right",
            render: (item) => (
              <div className="flex justify-end gap-1">
                <button
                  type="button"
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  aria-label={`Edit ${item.name}`}
                  onClick={() => startEdit(item)}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                  aria-label={`Delete ${item.name}`}
                  onClick={() => startDelete(item)}
                  disabled={busy}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  // The company of a single-record edit: active companies, plus its
  // current one if that has since become inactive (so it still shows).
  const editCompanyOptions =
    editor?.scope === "one" && editor.values.company && !pickable.some((option) => option.value === editor.values.company)
      ? [...pickable, ...companyOptions.filter((option) => option.value === editor.values.company).map((option) => ({ ...option, label: `${option.label} (inactive)` }))]
      : pickable;

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-indigo-600">
            <CalendarDays size={18} aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-[0.16em]">Work calendar</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Holidays</h1>
          <p className="mt-1 text-sm text-slate-500">
            {canManage
              ? "Holidays per company; add one for several companies at once. Limit one to states or locations to apply it only to employees working there. Optional holidays are days off only for employees who choose them."
              : "Holidays that apply to you. They don't count as working days for attendance or leave. Optional holidays count only once you choose them."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isHolidayManager && (
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shadow-sm" role="group" aria-label="Whose holidays">
              {[
                [false, "All companies"],
                [true, "My holidays"],
              ].map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={mine === value}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium ${mine === value ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"}`}
                  onClick={() => {
                    setEditor(null);
                    setMine(value);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shadow-sm" role="group" aria-label="View">
            {[
              ["list", "List", List],
              ["calendar", "Calendar", CalendarDays],
            ].map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${
                  view === value ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                }`}
                onClick={() => setView(value)}
              >
                <Icon size={14} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white shadow-sm">
            <button type="button" className="p-2.5 text-slate-600 hover:text-slate-900" aria-label="Previous year" onClick={() => setYear(year - 1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className="min-w-[4rem] text-center text-sm font-semibold text-slate-800" aria-live="polite">
              {year}
            </span>
            <button type="button" className="p-2.5 text-slate-600 hover:text-slate-900" aria-label="Next year" onClick={() => setYear(year + 1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          {canManage && (
            <button type="button" className="btn-primary h-10" onClick={openNew}>
              <Plus size={16} aria-hidden="true" /> Add holiday
            </button>
          )}
        </div>
      </div>

      <Alert msg={msg} />
      {result && <CreateResult result={result} onClose={() => setResult(null)} />}

      {!canManage && data && (
        <InfoBanner>
          {data.state ? (
            <>
              Showing holidays for your company and <strong>{data.state}</strong>.
            </>
          ) : (
            "Showing your company's holidays. State holidays appear once your work location has a state."
          )}
          {nextHoliday && (
            <>
              {" "}
              Next: <strong>{nextHoliday.name}</strong> on {formatDate(nextHoliday.date)}.
            </>
          )}
          {hasOptional && (
            <>
              {" "}
              Optional holidays chosen for {year}: <strong>{quota.used}</strong> of {quota.quota}. You can withdraw one until the day before.
            </>
          )}
        </InfoBanner>
      )}

      {asking && (
        <ScopeDialog
          action={asking.action}
          item={asking.item}
          onCancel={() => setAsking(null)}
          onChoose={(scope, holidayId) => {
            const { action, item } = asking;
            setAsking(null);
            if (action === "edit") openEdit(item, scope, holidayId);
            else remove(item, scope, holidayId);
          }}
        />
      )}

      {editor && (
        <form onSubmit={save} className="card space-y-5 p-6" aria-labelledby="holiday-editor-title" noValidate>
          <h2 id="holiday-editor-title" className="text-base font-semibold text-slate-900">
            {!editor.id ? "Add holiday" : editor.scope === "group" ? `Edit holiday for all ${editor.groupCompanies.length} companies` : "Edit holiday"}
          </h2>
          <FieldGrid layout="grid">
            <FormField
              field={{ name: "name", label: "Name", required: true, maxLength: 150 }}
              value={editor.values.name}
              error={editor.errors.name}
              onChange={setValue}
            />
            <FormField
              field={{ name: "date", label: "Date", kind: "date", required: true }}
              value={editor.values.date}
              error={editor.errors.date}
              onChange={setValue}
            />
            {!editor.id && (
              <FormField
                field={{
                  name: "companyIds",
                  label: "Companies",
                  kind: "multiselect",
                  required: true,
                  options: pickable,
                  noun: COMPANY_NOUN,
                  placeholder: "Select companies",
                  searchPlaceholder: "Search companies…",
                  hint: pickable.length
                    ? "One holiday for each selected company. Companies that already have a clashing holiday that day are skipped."
                    : "No active companies. Activate or add a company first.",
                }}
                value={editor.values.companyIds}
                error={editor.errors.companyIds}
                onChange={setValue}
              />
            )}
            {editor.id && editor.scope === "one" && (
              <FormField
                field={{ name: "company", label: "Company", kind: "select", required: true, options: editCompanyOptions }}
                value={editor.values.company}
                error={editor.errors.company}
                onChange={setValue}
              />
            )}
            {editor.id && editor.scope === "group" && (
              <div className="min-w-0">
                <p className="mb-1 text-sm font-medium text-slate-700">Companies</p>
                <CompanyChips companies={editor.groupCompanies} />
                <p className="mt-1 text-xs text-slate-500">The group keeps these companies. To change one, edit it on its own.</p>
              </div>
            )}
            <FormField
              field={{ name: "type", label: "Type", kind: "select", required: true, options: TYPES }}
              value={editor.values.type}
              error={editor.errors.type}
              onChange={setValue}
            />
            <FormField
              field={{
                name: "states",
                label: "Applies to states",
                kind: "chips",
                fullWidth: true,
                options: STATES.map((name) => ({ value: name, label: name })),
                hint: editor.values.states.length
                  ? "Only employees whose work location is in these states get this holiday, in every selected company."
                  : "None selected: every employee of the selected companies gets this holiday.",
              }}
              value={editor.values.states}
              error={editor.errors.states}
              onChange={setValue}
            />
            {locationCompany ? (
              <FormField
                field={{
                  name: "locations",
                  label: "Applies to locations",
                  kind: "multiselect",
                  fullWidth: true,
                  options: locationCompany === locationOptions.company ? locationOptions.options : [],
                  noun: { one: "location", many: "locations" },
                  placeholder: "All locations",
                  searchPlaceholder: "Search locations…",
                  hint: editor.values.locations.length
                    ? "Employees at these locations get this holiday, as well as those in the states above."
                    : "None selected: the states above decide, or every location if no state is picked.",
                }}
                value={editor.values.locations}
                error={editor.errors.locations}
                onChange={setValue}
              />
            ) : (
              editor.values.locations.length > 0 && (
                <p className="text-xs text-amber-700 sm:col-span-2">
                  This holiday is limited to locations, which works only for one company. Pick one company, or remove the locations by editing it on its own.
                </p>
              )
            )}
            {editor.values.type === "Optional" && (
              <p className="text-xs text-slate-500 sm:col-span-2">
                Optional: a working day unless an employee chooses it, up to their company&apos;s yearly limit (Company settings).
              </p>
            )}
            <FormField
              field={{ name: "description", label: "Description", kind: "textarea", fullWidth: true, maxLength: 500, rows: 2 }}
              value={editor.values.description}
              error={editor.errors.description}
              onChange={setValue}
            />
            <FormField
              field={{ name: "isActive", label: "Active (counts as a holiday)", kind: "checkbox" }}
              value={editor.values.isActive}
              onChange={setValue}
            />
          </FieldGrid>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary h-10" onClick={() => setEditor(null)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn-primary h-10" disabled={busy}>
              {busy
                ? "Saving…"
                : editor.id
                  ? editor.scope === "group"
                    ? `Save for all ${editor.groupCompanies.length}`
                    : "Save holiday"
                  : editor.values.companyIds.length > 1
                    ? `Add for ${plural(editor.values.companyIds.length)}`
                    : "Add holiday"}
            </button>
          </div>
        </form>
      )}

      <section className="card overflow-hidden" aria-labelledby="holiday-list-title">
        <div className="flex flex-wrap items-center justify-between gap-3 p-6 pb-4">
          <h2 id="holiday-list-title" className="text-base font-semibold text-slate-900">
            {year} · {items.length} holiday{items.length === 1 ? "" : "s"}
          </h2>
          {canManage && companies.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Company
              <select className="field-control h-10 w-auto" value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}>
                <option value="">All companies</option>
                {companyOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {view === "calendar" ? (
          <div className="px-6 pb-6">
            <HolidayCalendar year={year} items={items} today={today} />
          </div>
        ) : (
          <DataTable
            caption={`Holidays in ${year}`}
            columns={columns}
            rows={items}
            loading={loading && !data}
            emptyMessage={canManage ? "No holidays for this year yet. Add the first one." : "No holidays for this year."}
          />
        )}
      </section>
    </div>
  );
}
