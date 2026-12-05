import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";

import api, { errMsg } from "../api";
import Alert from "../components/shared/Alert";
import StatusBadge from "../components/shared/StatusBadge";
import DataTable from "../components/form/DataTable";
import FormField, { FieldGrid } from "../components/form/FormField";
import InfoBanner from "../components/form/InfoBanner";
import { GST_STATE_CODES } from "../modules/organization/utils/companyValidators.js";
import { listCompanies } from "../modules/organization/services/organizationService";

// Holidays. HR (holiday.manage) adds and edits holidays per company,
// optionally limited to states (matched to each employee's Location
// state). Everyone else sees the holidays that apply to them.

const TYPES = ["Company", "National", "State", "Other"];

// State names for the "applies to" chips (GST state list, without the
// non-state codes).
const STATES = [...new Set(Object.values(GST_STATE_CODES))]
  .filter((name) => !["Other Territory", "Centre Jurisdiction"].includes(name))
  .sort();

const emptyForm = (company = "") => ({
  name: "",
  date: "",
  type: "Company",
  company,
  states: [],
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

export default function Holidays() {
  const [year, setYear] = useState(() => Number(todayIst().slice(0, 4)));
  const [companyFilter, setCompanyFilter] = useState("");
  const [data, setData] = useState(null); // { canManage, items, state }
  const [loadedKey, setLoadedKey] = useState(null);
  const [reload, setReload] = useState(0);
  const [companies, setCompanies] = useState([]);
  const [msg, setMsg] = useState(null);

  // Editor: null (closed), or { id?: string, values, errors }
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);

  const key = `${year}|${companyFilter}|${reload}`;
  const loading = loadedKey !== key;
  const canManage = Boolean(data?.canManage);
  const today = todayIst();

  useEffect(() => {
    let ignore = false;
    api
      .get("/holidays", { params: { year, ...(companyFilter ? { company: companyFilter } : {}) } })
      .then((response) => !ignore && setData(response.data))
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }))
      .finally(() => !ignore && setLoadedKey(key));
    return () => {
      ignore = true;
    };
  }, [year, companyFilter, key]);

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
  const nextHoliday = items.find((item) => item.isActive !== false && item.date >= today);
  const companyOptions = companies.map((company) => ({ value: company._id, label: company.name }));
  const singleCompany = companies.length === 1 ? companies[0]._id : "";

  const openNew = () => setEditor({ values: emptyForm(companyFilter || singleCompany), errors: {} });
  const openEdit = (item) =>
    setEditor({
      id: item._id,
      values: {
        name: item.name,
        date: item.date,
        type: item.type || "Company",
        company: item.company?._id || item.company || "",
        states: item.states || [],
        description: item.description || "",
        isActive: item.isActive !== false,
      },
      errors: {},
    });

  const setValue = (name, value) =>
    setEditor((current) => ({
      ...current,
      values: { ...current.values, [name]: value },
      errors: { ...current.errors, [name]: undefined },
    }));

  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      if (editor.id) await api.put(`/holidays/${editor.id}`, editor.values);
      else await api.post("/holidays", editor.values);
      setMsg({ type: "success", text: `${editor.values.name} ${editor.id ? "updated" : "added"}.` });
      const savedYear = Number(editor.values.date.slice(0, 4));
      setEditor(null);
      if (savedYear !== year) setYear(savedYear);
      setReload((value) => value + 1);
    } catch (error) {
      const fields = error.response?.data?.fields;
      if (fields) setEditor((current) => ({ ...current, errors: fields }));
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item) => {
    if (busy || !window.confirm(`Delete ${item.name} (${formatDate(item.date)})?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.delete(`/holidays/${item._id}`);
      setMsg({ type: "success", text: `${item.name} deleted.` });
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
    { key: "type", header: "Type", render: (item) => item.type || "Company" },
    ...(canManage
      ? [{ key: "company", header: "Company", render: (item) => item.company?.name || <span className="text-amber-700">Not set</span> }]
      : []),
    {
      key: "states",
      header: "Applies to",
      render: (item) =>
        item.states?.length ? (
          <span className="block max-w-[16rem] whitespace-normal text-slate-700">{item.states.join(", ")}</span>
        ) : (
          <span className="text-slate-500">All locations</span>
        ),
    },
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
                  onClick={() => openEdit(item)}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                  aria-label={`Delete ${item.name}`}
                  onClick={() => remove(item)}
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
              ? "Holidays per company. Limit one to states to apply it only to employees whose location is in those states."
              : "Holidays that apply to you. They don't count as working days for attendance or leave."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
        </InfoBanner>
      )}

      {editor && (
        <form onSubmit={save} className="card space-y-5 p-6" aria-labelledby="holiday-editor-title" noValidate>
          <h2 id="holiday-editor-title" className="text-base font-semibold text-slate-900">
            {editor.id ? "Edit holiday" : "Add holiday"}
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
            <FormField
              field={{ name: "company", label: "Company", kind: "select", required: true, options: companyOptions }}
              value={editor.values.company}
              error={editor.errors.company}
              onChange={setValue}
            />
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
                  ? "Only employees whose work location is in these states get this holiday."
                  : "None selected: every employee of the company gets this holiday.",
              }}
              value={editor.values.states}
              error={editor.errors.states}
              onChange={setValue}
            />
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
              {busy ? "Saving…" : editor.id ? "Save holiday" : "Add holiday"}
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
        <DataTable
          caption={`Holidays in ${year}`}
          columns={columns}
          rows={items}
          loading={loading && !data}
          emptyMessage={canManage ? "No holidays for this year yet. Add the first one." : "No holidays for this year."}
        />
      </section>
    </div>
  );
}
