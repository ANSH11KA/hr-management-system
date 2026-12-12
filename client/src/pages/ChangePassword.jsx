import { useState } from "react";
import { CircleCheck } from "lucide-react";

import api, { errMsg } from "../api";
import { useAuth } from "../hooks/useAuth";
import PasswordField from "../components/auth/PasswordField";
import { PASSWORD_HINT, fieldsOf, passwordProblem } from "../components/auth/passwordRules";

// /change-password, from the account menu. Own account only. On success the
// server ends every other session and returns a new token for this one.
export default function ChangePassword() {
  const { user } = useAuth();
  const empty = { currentPassword: "", newPassword: "", confirmPassword: "" };
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setDone("");
  };

  const submit = async (event) => {
    event.preventDefault();
    const next = {};
    if (!form.currentPassword) next.currentPassword = "Enter your current password.";
    const problem = passwordProblem(form.newPassword, user || {});
    if (problem) next.newPassword = problem;
    else if (form.newPassword === form.currentPassword) next.newPassword = "Choose a password different from your current one.";
    if (!next.newPassword && form.newPassword !== form.confirmPassword) next.confirmPassword = "The new passwords don't match.";
    setErrors(next);
    setError("");
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const { data } = await api.post("/auth/change-password", form);
      localStorage.setItem("token", data.token); // this session carries on
      setForm(empty);
      setDone(data.message);
    } catch (err) {
      const fields = fieldsOf(err);
      if (Object.keys(fields).length) setErrors(fields);
      else setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md space-y-4">
      <div>
        <h1 className="page-title">Change password</h1>
        <p className="text-label text-ink-muted">Your other devices are signed out when it changes; this one stays signed in.</p>
      </div>

      <form onSubmit={submit} noValidate className="card space-y-4 p-5">
        {done && (
          <p role="status" className="flex items-center gap-2 rounded-md bg-tone-ok-bg px-3 py-2 text-label font-medium text-tone-ok-fg">
            <CircleCheck size={16} aria-hidden="true" /> {done}
          </p>
        )}
        <PasswordField label="Current password" autoComplete="current-password" value={form.currentPassword} onChange={set("currentPassword")} error={errors.currentPassword} autoFocus />
        <PasswordField label="New password" value={form.newPassword} onChange={set("newPassword")} error={errors.newPassword} hint={PASSWORD_HINT} />
        <PasswordField label="Type the new password again" value={form.confirmPassword} onChange={set("confirmPassword")} error={errors.confirmPassword} />
        {error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-label font-medium text-error">
            {error}
          </p>
        )}
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Change password"}
        </button>
      </form>
    </div>
  );
}
