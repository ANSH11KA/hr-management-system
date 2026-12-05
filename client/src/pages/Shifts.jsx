import { useEffect, useState } from "react";
import { Clock, Pencil, Plus, Search, Trash2, Users, X } from "lucide-react";

import api, { errMsg } from "../api";
import Alert from "../components/shared/Alert";
import StatusBadge from "../components/shared/StatusBadge";
import DataTable from "../components/form/DataTable";
import FormField, { FieldGrid } from "../components/form/FormField";
import InfoBanner from "../components/form/InfoBanner";
import { listCompanies } from "../modules/organization/services/organizationService";

// Shifts (shift.manage). Which shift an employee works: their own shift,
// else their location's, else the company default. Attendance judges
// lateness, break limit and half / full day by it.

const emptyForm = (company) => ({
  name: "",
  code: "",
  company,
  startTime: "09:30",
  endTime: "18:30",
  graceMinutes: "15",
  halfDayMinutes: "240",
  fullDayMinutes: "480",
  maxBreakMinutes: "60",
  isNightShift: false,
  isDefault: false,
  isActive: true,
});

const NUMBER_FIELDS = ["graceMinutes", "halfDayMinutes", "fullDayMinutes", "maxBreakMinutes"];

const hours = (minutes) => {
  const value = Number(minutes) || 0;
  const h = Math.floor(value / 60);
  const m = value % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
};

const lateAfter = (shift) => {
  const [h, m] = shift.startTime.split(":").map(Number);
  const total = h * 60 + m + Number(shift.graceMinutes || 0);
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

function Assignments({ shift, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [locationIds, setLocationIds] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [search, setSearch] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    let ignore = false;
    api
      .get(`/shifts/${shift._id}/assignments`)
      .then(({ data: result }) => {
        if (ignore) return;
        setData(result);
        setLocationIds(result.locations.map((location) => location._id));
        setEmployees(result.employees);
      })
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [shift._id]);

  useEffect(() => {
    let ignore = false;
    const timer = setTimeout(() => {
      api
        .get(`/shifts/${shift._id}/candidates`, { params: { search } })
        .then(({ data: result }) => !ignore && setCandidates(result))
        .catch(() => !ignore && setCandidates([]));
    }, 250);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [shift._id, search]);

  const chosen = new Set(employees.map((employee) => employee._id));

  const toggleLocation = (id) =>
    setLocationIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.put(`/shifts/${shift._id}/assignments`, {
        locationIds,
        employeeIds: employees.map((employee) => employee._id),
      });
      onSaved(`${shift.name}: assignments saved.`);
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card space-y-5 p-6" aria-labelledby="shift-assign-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="shift-assign-title" className="text-base font-semibold text-slate-900">
            Assign {shift.name}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            An employee's own shift wins over their location's. Employees without either work the company default.
          </p>
        </div>
        <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <Alert msg={msg} />

      {!data ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-slate-800">Locations</legend>
            {data.companyLocations.length === 0 ? (
              <p className="text-sm text-slate-500">This company has no locations.</p>
            ) : (
              <ul className="max-h-72 space-y-1 overflow-y-auto">
                {data.companyLocations.map((location) => {
                  const other = location.shift && String(location.shift) !== String(shift._id);
                  return (
                    <li key={location._id}>
                      <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={locationIds.includes(location._id)}
                          onChange={() => toggleLocation(location._id)}
                        />
                        <span className="text-slate-800">{location.name}</span>
                        {location.code && <span className="text-xs text-slate-400">{location.code}</span>}
                        {other && !locationIds.includes(location._id) && (
                          <span className="ml-auto text-xs text-slate-400">has another shift</span>
                        )}
                        {location.isActive === false && <span className="ml-auto text-xs text-slate-400">inactive</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </fieldset>

          <div>
            <p className="mb-2 text-sm font-semibold text-slate-800">Individual employees ({employees.length})</p>
            {employees.length > 0 && (
              <ul className="mb-3 flex flex-wrap gap-2">
                {employees.map((employee) => (
                  <li
                    key={employee._id}
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-50 py-1 pl-3 pr-1 text-xs font-medium text-indigo-800"
                  >
                    {employee.name} · {employee.employeeId}
                    <button
                      type="button"
                      className="rounded-full p-1 hover:bg-indigo-100"
                      aria-label={`Remove ${employee.name}`}
                      onClick={() => setEmployees((current) => current.filter((item) => item._id !== employee._id))}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label className="relative block">
              <span className="sr-only">Search employees</span>
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                className="field-control h-10 pl-9"
                placeholder="Search by name or employee ID"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <ul className="mt-2 max-h-56 overflow-y-auto">
              {candidates
                .filter((candidate) => !chosen.has(candidate._id))
                .map((candidate) => (
                  <li key={candidate._id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50"
                      onClick={() =>
                        setEmployees((current) => [...current, { _id: candidate._id, name: candidate.name, employeeId: candidate.employeeId }])
                      }
                    >
                      <Plus size={14} className="text-slate-400" aria-hidden="true" />
                      <span className="text-slate-800">{candidate.name}</span>
                      <span className="text-xs text-slate-400">{candidate.employeeId}</span>
                      {candidate.shift && <span className="ml-auto text-xs text-slate-400">now: {candidate.shift.name}</span>}
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary h-10" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="btn-primary h-10" onClick={save} disabled={busy || !data}>
          {busy ? "Saving…" : "Save assignments"}
        </button>
      </div>
    </section>
  );
}

export default function Shifts() {
  const [companies, setCompanies] = useState([]);
  const [company, setCompany] = useState("");
  const [shifts, setShifts] = useState([]);
  const [loadedKey, setLoadedKey] = useState(null);
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState(null);
  const [editor, setEditor] = useState(null); // { id?, values, errors }
  const [assigning, setAssigning] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    listCompanies("all")
      .then((response) => {
        if (ignore) return;
        const list = response.companies || [];
        setCompanies(list);
        setCompany((current) => current || list[0]?._id || "");
      })
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, []);

  const key = `${company}|${reload}`;
  const loading = Boolean(company) && loadedKey !== key;

  useEffect(() => {
    if (!company) return undefined;
    let ignore = false;
    api
      .get("/shifts", { params: { company } })
      .then((response) => !ignore && setShifts(response.data))
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }))
      .finally(() => !ignore && setLoadedKey(key));
    return () => {
      ignore = true;
    };
  }, [company, key]);

  const openNew = () => {
    setAssigning(null);
    setEditor({ values: emptyForm(company), errors: {} });
  };

  const openEdit = (shift) => {
    setAssigning(null);
    setEditor({
      id: shift._id,
      values: {
        ...emptyForm(company),
        ...Object.fromEntries(Object.keys(emptyForm(company)).map((name) => [name, shift[name]])),
        ...Object.fromEntries(NUMBER_FIELDS.map((name) => [name, String(shift[name] ?? "")])),
        company: String(shift.company),
      },
      isDefault: shift.isDefault,
      errors: {},
    });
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
    setBusy(true);
    setMsg(null);
    try {
      if (editor.id) await api.put(`/shifts/${editor.id}`, editor.values);
      else await api.post("/shifts", editor.values);
      setMsg({ type: "success", text: `${editor.values.name} ${editor.id ? "updated" : "added"}.` });
      setEditor(null);
      setReload((value) => value + 1);
    } catch (error) {
      const fields = error.response?.data?.fields;
      if (fields) setEditor((current) => ({ ...current, errors: fields }));
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (shift) => {
    const assigned = shift.locationCount + shift.employeeCount;
    const note = assigned ? ` Its ${assigned} assignment${assigned === 1 ? "" : "s"} fall back to the location or company default.` : "";
    if (busy || !window.confirm(`Delete ${shift.name}?${note}`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.delete(`/shifts/${shift._id}`);
      setMsg({ type: "success", text: `${shift.name} deleted.` });
      if (assigning?._id === shift._id) setAssigning(null);
      setReload((value) => value + 1);
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: "name",
      header: "Shift",
      render: (shift) => (
        <div>
          <p className="font-medium text-slate-900">
            {shift.name}
            {shift.isDefault && (
              <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">Default</span>
            )}
          </p>
          {shift.code && <p className="text-xs text-slate-500">{shift.code}</p>}
        </div>
      ),
    },
    {
      key: "time",
      header: "Timing",
      render: (shift) => (
        <div>
          <p className="text-slate-800">
            {shift.startTime}–{shift.endTime}
            {shift.isNightShift && <span className="ml-1 text-xs text-slate-500">(next day)</span>}
          </p>
          <p className="text-xs text-slate-500">Late after {lateAfter(shift)}</p>
        </div>
      ),
    },
    {
      key: "day",
      header: "Half / full day",
      render: (shift) => `${hours(shift.halfDayMinutes)} / ${hours(shift.fullDayMinutes)}`,
    },
    { key: "break", header: "Break", render: (shift) => hours(shift.maxBreakMinutes) },
    {
      key: "assigned",
      header: "Assigned",
      render: (shift) =>
        shift.isDefault ? (
          <span className="text-slate-500">Everyone else</span>
        ) : (
          `${shift.locationCount} location${shift.locationCount === 1 ? "" : "s"}, ${shift.employeeCount} employee${
            shift.employeeCount === 1 ? "" : "s"
          }`
        ),
    },
    {
      key: "status",
      header: "Status",
      render: (shift) =>
        shift.isActive === false ? (
          <StatusBadge value="inactive" label="Inactive" tone="neutral" />
        ) : (
          <StatusBadge value="active" label="Active" tone="ok" />
        ),
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      render: (shift) => (
        <div className="flex justify-end gap-1">
          {!shift.isDefault && shift.isActive !== false && (
            <button
              type="button"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label={`Assign ${shift.name}`}
              title="Assign to locations and employees"
              onClick={() => {
                setEditor(null);
                setAssigning(shift);
              }}
            >
              <Users size={16} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            aria-label={`Edit ${shift.name}`}
            onClick={() => openEdit(shift)}
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
          {!shift.isDefault && (
            <button
              type="button"
              className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
              aria-label={`Delete ${shift.name}`}
              onClick={() => remove(shift)}
              disabled={busy}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const companyOptions = companies.map((item) => ({ value: item._id, label: item.name }));
  const number = (name, label, hint) => (
    <FormField
      field={{ name, label, kind: "number", required: true, min: 0, max: 1440, step: 1, hint }}
      value={editor.values[name]}
      error={editor.errors[name]}
      onChange={setValue}
    />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-indigo-600">
            <Clock size={18} aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-[0.16em]">Work calendar</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Shifts</h1>
          <p className="mt-1 text-sm text-slate-500">
            Working hours, grace period and half / full day per shift. Attendance judges each day by the shift in force at check-in.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {companies.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Company
              <select
                className="field-control h-10 w-auto"
                value={company}
                onChange={(event) => {
                  setEditor(null);
                  setAssigning(null);
                  setCompany(event.target.value);
                }}
              >
                {companyOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="btn-primary h-10" onClick={openNew} disabled={!company}>
            <Plus size={16} aria-hidden="true" /> Add shift
          </button>
        </div>
      </div>

      <Alert msg={msg} />

      {companies.length === 0 && !msg && <InfoBanner>Add a company first; shifts belong to a company.</InfoBanner>}

      {editor && (
        <form onSubmit={save} className="card space-y-5 p-6" aria-labelledby="shift-editor-title" noValidate>
          <h2 id="shift-editor-title" className="text-base font-semibold text-slate-900">
            {editor.id ? "Edit shift" : "Add shift"}
          </h2>
          <FieldGrid layout="grid">
            <FormField
              field={{ name: "name", label: "Name", required: true, maxLength: 80 }}
              value={editor.values.name}
              error={editor.errors.name}
              onChange={setValue}
            />
            <FormField
              field={{ name: "code", label: "Code", maxLength: 20 }}
              value={editor.values.code}
              error={editor.errors.code}
              onChange={setValue}
            />
            <FormField
              field={{ name: "startTime", label: "Starts", kind: "time", required: true }}
              value={editor.values.startTime}
              error={editor.errors.startTime}
              onChange={setValue}
            />
            <FormField
              field={{ name: "endTime", label: "Ends", kind: "time", required: true }}
              value={editor.values.endTime}
              error={editor.errors.endTime}
              onChange={setValue}
            />
            {number("graceMinutes", "Grace (minutes)", "Checking in later than start + grace is late.")}
            {number("maxBreakMinutes", "Break limit (minutes)")}
            {number("halfDayMinutes", "Half day (working minutes)")}
            {number("fullDayMinutes", "Full day (working minutes)")}
            <FormField
              field={{ name: "isNightShift", label: "Night shift (ends the next day)", kind: "checkbox" }}
              value={editor.values.isNightShift}
              onChange={setValue}
              error={editor.errors.isNightShift}
            />
            <FormField
              field={{
                name: "isDefault",
                label: "Company default",
                kind: "checkbox",
                hint: editor.isDefault ? "Make another shift the default to change this." : undefined,
              }}
              value={editor.values.isDefault}
              onChange={setValue}
              disabled={editor.isDefault}
              error={editor.errors.isDefault}
            />
            <FormField
              field={{ name: "isActive", label: "Active", kind: "checkbox" }}
              value={editor.values.isActive}
              onChange={setValue}
              error={editor.errors.isActive}
            />
          </FieldGrid>
          {editor.values.isNightShift && (
            <InfoBanner>Attendance still counts a night shift on its check-in date; overnight handling comes later.</InfoBanner>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary h-10" onClick={() => setEditor(null)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn-primary h-10" disabled={busy}>
              {busy ? "Saving…" : editor.id ? "Save shift" : "Add shift"}
            </button>
          </div>
        </form>
      )}

      {assigning && (
        <Assignments
          key={assigning._id}
          shift={assigning}
          onClose={() => setAssigning(null)}
          onSaved={(text) => {
            setAssigning(null);
            setMsg({ type: "success", text });
            setReload((value) => value + 1);
          }}
        />
      )}

      <section className="card overflow-hidden" aria-labelledby="shift-list-title">
        <h2 id="shift-list-title" className="p-6 pb-4 text-base font-semibold text-slate-900">
          {shifts.length} shift{shifts.length === 1 ? "" : "s"}
        </h2>
        <DataTable caption="Shifts" columns={columns} rows={shifts} loading={loading && !shifts.length} emptyMessage="No shifts yet." />
      </section>
    </div>
  );
}
