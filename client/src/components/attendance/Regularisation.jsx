import { useEffect, useState } from "react";
import { Check, ClipboardPen, X } from "lucide-react";

import api, { errMsg } from "../../api";
import Alert from "../shared/Alert";
import StatusBadge from "../shared/StatusBadge";
import FormField, { FieldGrid } from "../form/FormField";
import { MANUAL_ENTRY_WINDOW_DAYS, fmtDate, istDate, istTime } from "./regularisationDates";

// Attendance regularisation: correct a past day.
//   RegularisationForm   ask for one day (employee)
//   FullDayRequestForm   ask HR to count a Half day as a Full day
//   MyRegularisations    own requests, cancel pending ones
//   RegularisationReview pending requests to approve / reject (reviewers)
//   ManualEntryForm      HR enters a day for an employee
// Server rules: attendance/services/regularisationRules.js.

const times = (checkInAt, checkOutAt) =>
  checkInAt ? `${istTime(checkInAt)}–${checkOutAt ? istTime(checkOutAt) : "?"}` : "No record";

// What a request asks for.
const asked = (item) => (item.type === "full_day" ? "Full day" : times(item.checkInAt, item.checkOutAt));

// record: a Half day (real record). Only HR approves.
export function FullDayRequestForm({ record, onClose, onSaved }) {
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/attendance/regularisations", { type: "full_day", date: record.date, reason });
      onSaved(`Full-day request for ${fmtDate(record.date)} sent to HR.`);
    } catch (error) {
      setErrors(error.response?.data?.fields || {});
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card space-y-4 p-5" aria-labelledby="full-day-title" noValidate>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="full-day-title" className="text-base font-semibold text-slate-900">
            Count {fmtDate(record.date)} as a full day
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Now: {times(record.checkInAt, record.checkOutAt)} · Half Day. HR approves full-day requests.
          </p>
        </div>
        <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <Alert msg={msg} />
      <FieldGrid layout="grid">
        <FormField
          field={{ name: "reason", label: "Reason", kind: "textarea", required: true, fullWidth: true, maxLength: 500, rows: 2 }}
          value={reason}
          error={errors.reason}
          onChange={(_, value) => {
            setReason(value);
            setErrors((current) => ({ ...current, reason: undefined }));
          }}
        />
      </FieldGrid>
      {errors.date && <p className="text-sm text-red-700">{errors.date}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary h-10" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn-primary h-10" disabled={busy}>
          {busy ? "Sending…" : "Send to HR"}
        </button>
      </div>
    </form>
  );
}

// record: the day's attendance row (real or synthetic).
export function RegularisationForm({ record, onClose, onSaved }) {
  const [values, setValues] = useState({
    checkIn: istTime(record.checkInAt) || "",
    checkOut: istTime(record.checkOutAt) || "",
    reason: "",
  });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const setValue = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/attendance/regularisations", { date: record.date, ...values });
      onSaved(`Regularisation for ${fmtDate(record.date)} sent for approval.`);
    } catch (error) {
      setErrors(error.response?.data?.fields || {});
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card space-y-4 p-5" aria-labelledby="regularise-title" noValidate>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="regularise-title" className="text-base font-semibold text-slate-900">
            Regularise {fmtDate(record.date)}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Now: {times(record.checkInAt, record.checkOutAt)} · {record.status}. Your manager or HR approves the correction.
          </p>
        </div>
        <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <Alert msg={msg} />
      <FieldGrid layout="grid">
        <FormField
          field={{ name: "checkIn", label: "Check-in", kind: "time", required: true }}
          value={values.checkIn}
          error={errors.checkIn}
          onChange={setValue}
        />
        <FormField
          field={{ name: "checkOut", label: "Check-out", kind: "time", required: true }}
          value={values.checkOut}
          error={errors.checkOut}
          onChange={setValue}
        />
        <FormField
          field={{ name: "reason", label: "Reason", kind: "textarea", required: true, fullWidth: true, maxLength: 500, rows: 2 }}
          value={values.reason}
          error={errors.reason}
          onChange={setValue}
        />
      </FieldGrid>
      {errors.date && <p className="text-sm text-red-700">{errors.date}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary h-10" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn-primary h-10" disabled={busy}>
          {busy ? "Sending…" : "Send for approval"}
        </button>
      </div>
    </form>
  );
}

// "YYYY-MM-DD" `days` before today (IST).
const daysBefore = (days) => {
  const date = new Date(`${istDate()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};

const employeeLabel = (employee) => {
  const personal = employee.personal || {};
  const name = [personal.firstName, personal.middleName, personal.lastName].filter(Boolean).join(" ") || employee.user?.name || "Employee";
  return `${name} (${employee.employeeId || "no ID"})`;
};

// HR enters a day's times for an employee (attendance.manual_entry). The
// server records it as a regularisation approved by HR, so the day keeps
// its before / after; it is refused while the employee has a pending
// request for the day.
export function ManualEntryForm({ onClose, onSaved }) {
  const [search, setSearch] = useState("");
  const [matches, setMatches] = useState([]);
  const [values, setValues] = useState({ employee: "", date: "", checkIn: "", checkOut: "", reason: "" });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  // Active employees matching the search, 20 at a time.
  useEffect(() => {
    const text = search.trim();
    if (text.length < 2) return undefined;
    let ignore = false;
    const timer = setTimeout(() => {
      api
        .get("/employees", { params: { search: text, limit: 20 } })
        .then(({ data }) => {
          if (!ignore) setMatches((data.items || []).filter((item) => ["active", "probation"].includes(item.employmentStatus)));
        })
        .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }));
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [search]);

  const setValue = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/attendance/manual-entries", values);
      const chosen = matches.find((item) => item._id === values.employee);
      onSaved(`Attendance for ${chosen ? employeeLabel(chosen) : "the employee"} on ${fmtDate(values.date)} entered.`);
    } catch (error) {
      setErrors(error.response?.data?.fields || {});
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card space-y-4 p-5" aria-labelledby="manual-entry-title" noValidate>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="manual-entry-title" className="text-base font-semibold text-slate-900">
            Enter attendance for an employee
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Sets the day's check-in and check-out (up to {MANUAL_ENTRY_WINDOW_DAYS} days back). It is recorded as a correction approved by you, with
            what the day held before.
          </p>
        </div>
        <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <Alert msg={msg} />
      <FieldGrid layout="grid">
        <FormField
          field={{ name: "search", label: "Find employee", placeholder: "Name or employee ID", hint: "Type at least 2 characters." }}
          value={search}
          onChange={(_, value) => setSearch(value)}
        />
        <FormField
          field={{
            name: "employee",
            label: "Employee",
            kind: "select",
            required: true,
            placeholder: matches.length ? "Select the employee" : "Search first",
            options: matches.map((item) => ({ value: item._id, label: employeeLabel(item) })),
          }}
          value={values.employee}
          error={errors.employee}
          onChange={setValue}
        />
        <FormField
          field={{ name: "date", label: "Date", kind: "date", required: true, min: daysBefore(MANUAL_ENTRY_WINDOW_DAYS), max: istDate() }}
          value={values.date}
          error={errors.date}
          onChange={setValue}
        />
        <FormField
          field={{ name: "checkIn", label: "Check-in", kind: "time", required: true }}
          value={values.checkIn}
          error={errors.checkIn}
          onChange={setValue}
        />
        <FormField
          field={{ name: "checkOut", label: "Check-out", kind: "time", required: true, hint: "Earlier than check-in means the next morning (night shifts)." }}
          value={values.checkOut}
          error={errors.checkOut}
          onChange={setValue}
        />
        <FormField
          field={{ name: "reason", label: "Reason", kind: "textarea", required: true, fullWidth: true, maxLength: 500, rows: 2 }}
          value={values.reason}
          error={errors.reason}
          onChange={setValue}
        />
      </FieldGrid>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary h-10" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn-primary h-10" disabled={busy}>
          {busy ? "Saving…" : "Enter attendance"}
        </button>
      </div>
    </form>
  );
}

export function MyRegularisations({ reloadKey, onChanged }) {
  const [items, setItems] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    api
      .get("/attendance/regularisations/me")
      .then(({ data }) => !ignore && setItems(data))
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  const cancel = async (item) => {
    if (busy || !window.confirm(`Cancel the request for ${fmtDate(item.date)}?`)) return;
    setBusy(true);
    try {
      await api.patch(`/attendance/regularisations/${item._id}/cancel`);
      onChanged();
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  if (!items?.length && !msg) return null;

  return (
    <section className="card p-5" aria-labelledby="my-regularisations-title">
      <h2 id="my-regularisations-title" className="text-base font-semibold text-slate-900">
        My regularisation requests
      </h2>
      <Alert msg={msg} />
      <ul className="mt-3 divide-y divide-slate-100">
        {(items || []).map((item) => (
          <li key={item._id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
            <span className="w-28 font-medium text-slate-800">{fmtDate(item.date)}</span>
            <span className="text-slate-600">{asked(item)}</span>
            <StatusBadge value={item.status} />
            {item.source === "hr" && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Entered by HR</span>
            )}
            <span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={item.reviewNote || item.reason}>
              {item.reviewNote ? `Reviewer: ${item.reviewNote}` : item.reason}
            </span>
            {item.status === "Pending" && (
              <button type="button" className="btn-secondary h-8 px-3 text-xs" onClick={() => cancel(item)} disabled={busy}>
                Cancel
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RegularisationReview({ onReviewed }) {
  const [items, setItems] = useState(null);
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [notes, setNotes] = useState({});

  useEffect(() => {
    let ignore = false;
    api
      .get("/attendance/regularisations", { params: { status: "Pending" } })
      .then(({ data }) => !ignore && setItems(data))
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [reload]);

  const review = async (item, status) => {
    if (busyId) return;
    setBusyId(item._id);
    setMsg(null);
    try {
      await api.patch(`/attendance/regularisations/${item._id}/review`, { status, note: notes[item._id] || "" });
      setMsg({ type: "success", text: `${item.employee?.name}, ${fmtDate(item.date)}: ${status.toLowerCase()}.` });
      setReload((value) => value + 1);
      onReviewed?.();
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusyId(null);
    }
  };

  if (!items?.length && !msg) return null;

  return (
    <section className="card p-5" aria-labelledby="review-regularisations-title">
      <div className="flex items-center gap-2">
        <ClipboardPen size={18} className="text-indigo-600" aria-hidden="true" />
        <h2 id="review-regularisations-title" className="text-base font-semibold text-slate-900">
          Regularisation requests ({items?.length || 0})
        </h2>
      </div>
      <Alert msg={msg} />
      <ul className="mt-3 divide-y divide-slate-100">
        {(items || []).map((item) => (
          <li key={item._id} className="space-y-2 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-semibold text-slate-800">
                {item.employee?.name} <span className="text-xs font-normal text-slate-400">{item.employee?.employeeId}</span>
              </span>
              <span className="text-slate-700">{fmtDate(item.date)}</span>
              <span className="text-slate-500">Now: {times(item.current?.checkInAt, item.current?.checkOutAt)}</span>
              <span className="font-medium text-indigo-700">Asked: {asked(item)}</span>
              {item.type === "full_day" && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">Full-day request</span>}
            </div>
            <p className="text-slate-600">{item.reason}</p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                className="field-control h-9 min-w-[14rem] flex-1"
                placeholder="Note (needed to reject)"
                aria-label={`Note for ${item.employee?.name}, ${fmtDate(item.date)}`}
                maxLength={1000}
                value={notes[item._id] || ""}
                onChange={(event) => setNotes((current) => ({ ...current, [item._id]: event.target.value }))}
              />
              <button type="button" className="btn-primary h-9 px-3" onClick={() => review(item, "Approved")} disabled={Boolean(busyId)}>
                <Check size={14} aria-hidden="true" /> Approve
              </button>
              <button type="button" className="btn-secondary h-9 px-3" onClick={() => review(item, "Rejected")} disabled={Boolean(busyId)}>
                <X size={14} aria-hidden="true" /> Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
