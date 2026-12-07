// My notification settings: in-app is always on; email can be switched
// off per category, except payslip emails (they carry no amounts, only a
// link to sign in). GET / PUT /notifications/preferences.
import { useEffect, useState } from "react";
import { Bell, Mail } from "lucide-react";
import api, { errMsg } from "../../api";

export default function NotificationSettings() {
  const [state, setState] = useState({ loading: true, items: [], error: "" });
  const [saving, setSaving] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let ignore = false;
    api
      .get("/notifications/preferences")
      .then((res) => !ignore && setState({ loading: false, items: res.data?.preferences || [], error: "" }))
      .catch((err) => !ignore && setState({ loading: false, items: [], error: errMsg(err) }));
    return () => {
      ignore = true;
    };
  }, []);

  const toggle = async (item) => {
    setSaving(item.key);
    setMessage("");
    try {
      const res = await api.put("/notifications/preferences", { categories: { [item.key]: { email: !item.email } } });
      setState((s) => ({ ...s, items: res.data?.preferences || s.items, error: "" }));
      setMessage(`Email for "${item.label}" turned ${item.email ? "off" : "on"}.`);
    } catch (err) {
      setState((s) => ({ ...s, error: errMsg(err) }));
    } finally {
      setSaving("");
    }
  };

  return (
    <section className="card space-y-3 p-6">
      <div className="flex items-center gap-2">
        <Bell size={18} className="text-indigo-600" />
        <h2 className="text-base font-semibold text-slate-900">Notification settings</h2>
      </div>
      <p className="text-sm text-slate-500">Notifications always appear in the bell. Choose which ones also come by email.</p>
      {state.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{state.error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      {state.loading ? (
        <p className="text-sm text-slate-500">Loading settings...</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {state.items.map((item) => (
            <li key={item.key} className="flex items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-800">{item.label}</p>
                {item.emailLocked && <p className="text-xs text-slate-500">Always emailed: the email only says it is ready, with a link to sign in.</p>}
              </div>
              <label className={`flex items-center gap-2 text-sm ${item.emailLocked ? "text-slate-400" : "text-slate-700"}`}>
                <Mail size={16} />
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={item.email}
                  disabled={item.emailLocked || saving === item.key}
                  onChange={() => toggle(item)}
                  aria-label={`Email for ${item.label}`}
                />
                Email
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
