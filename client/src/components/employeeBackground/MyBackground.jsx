import { useEffect, useMemo, useState } from "react";
import { Pencil } from "lucide-react";

import { errMsg } from "../../api";
import { backgroundToForm, checkBackground } from "../../shared/employeeBackground.js";
import { EmergencyContactsEditor } from "./BackgroundEditors";
import BackgroundView from "./BackgroundView";
import { errorsFromServer, getMyBackground, saveMyContacts } from "./backgroundApi";

const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const fieldId = (path) => `f-background-${path.replace(/\./g, "-")}`;

// Profile: the employee's own education, emergency contacts, previous
// employment and references. They may change their emergency contacts
// (HR is told); the rest is changed by HR.
//   me  { phone, personal: { dateOfBirth } } for the checks
export default function MyBackground({ me }) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [contacts, setContacts] = useState(null);
  const [touched, setTouched] = useState({});
  const [showAll, setShowAll] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ tone: "", text: "" });

  useEffect(() => {
    getMyBackground()
      .then(setData)
      .catch((error) => setLoadError(errMsg(error)));
  }, []);

  const ctx = { today: istToday(), dob: String(me?.personal?.dateOfBirth || "").slice(0, 10), ownPhone: me?.phone || "", parts: ["emergency"] };
  const errors = useMemo(
    () => (contacts ? { ...checkBackground({ emergencyContacts: contacts }, ctx), ...serverErrors } : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contacts, serverErrors, me?.phone, me?.personal?.dateOfBirth]
  );

  if (loadError) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{loadError}</p>;
  if (!data) return <p role="status" className="text-sm text-slate-500">Loading…</p>;

  const bind = (path) => {
    const [, index, key] = path.split(".");
    return {
      id: fieldId(path),
      value: contacts?.[Number(index)]?.[key],
      error: showAll || touched[path] ? errors[path] : undefined,
      onBlur: () => setTouched((t) => ({ ...t, [path]: true })),
      onChange: (value) => {
        setContacts((list) => list.map((c, i) => (i === Number(index) ? { ...c, [key]: value } : c)));
        setServerErrors((e) => {
          const next = { ...e };
          delete next[path];
          return next;
        });
      },
    };
  };

  const save = async () => {
    setShowAll(true);
    const local = checkBackground({ emergencyContacts: contacts }, ctx);
    if (Object.keys(local).length) {
      setMessage({ tone: "error", text: "Some details need attention. They are marked below." });
      return;
    }
    setSaving(true);
    try {
      const out = await saveMyContacts(contacts);
      setData(out);
      setContacts(null);
      setMessage({ tone: "ok", text: out.message || "Saved." });
    } catch (error) {
      setServerErrors(errorsFromServer(error));
      setMessage({ tone: "error", text: errMsg(error) });
    } finally {
      setSaving(false);
    }
  };

  const note = message.text && (
    <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-md px-3 py-2 text-sm ${message.tone === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>
      {message.text}
    </p>
  );

  return (
    <div className="space-y-5" data-testid="my-background">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-900">Emergency contacts</h3>
          {!contacts && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setContacts(backgroundToForm(data.background).emergencyContacts);
                setTouched({});
                setShowAll(false);
                setServerErrors({});
                setMessage({ tone: "", text: "" });
              }}
            >
              <Pencil size={15} aria-hidden="true" /> Update
            </button>
          )}
        </div>
        {contacts ? (
          <>
            <p className="text-sm text-slate-500">The first is required. The two numbers must differ, and neither can be your own. HR is told when you change them.</p>
            <EmergencyContactsEditor background={{ emergencyContacts: contacts }} bind={bind} />
            {note}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary" disabled={saving} onClick={() => { setContacts(null); setMessage({ tone: "", text: "" }); }}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={saving} onClick={save}>
                {saving ? "Saving…" : "Save contacts"}
              </button>
            </div>
          </>
        ) : (
          <>
            {note}
            <BackgroundView background={data.background} show={["emergency"]} />
          </>
        )}
      </section>
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-slate-900">Education and experience</h3>
        <p className="text-sm text-slate-500">Recorded by HR. Ask HR to change anything here.</p>
        <BackgroundView background={{ ...data.background, legacy: false }} show={["education", "employment"]} />
      </section>
    </div>
  );
}
