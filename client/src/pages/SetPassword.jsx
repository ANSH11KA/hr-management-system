import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CircleCheck, Eye, EyeOff, KeyRound } from "lucide-react";

import { errMsg } from "../api";
import { acceptInvite, getInvite } from "../modules/employees/create/employeeCreateService";

// Public: /set-password/:token, from the link HR sends a new employee.
// Mirrors the server rule (8+ characters, a letter and a number, not the
// email or name); the server checks again.
const passwordProblem = (password, { email = "", name = "" } = {}) => {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use letters and at least one number.";
  const lower = password.toLowerCase();
  const local = email.split("@")[0].toLowerCase();
  const first = name.trim().split(/\s+/)[0]?.toLowerCase() || "";
  if (local.length >= 3 && lower.includes(local)) return "Don't use your email address in the password.";
  if (first.length >= 3 && lower.includes(first)) return "Don't use your name in the password.";
  return "";
};

export default function SetPassword() {
  const { token } = useParams();
  const [invite, setInvite] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    let ignore = false;
    getInvite(token)
      .then((data) => !ignore && setInvite(data))
      .catch((err) => !ignore && setLoadError(errMsg(err)));
    return () => {
      ignore = true;
    };
  }, [token]);

  const submit = async (event) => {
    event.preventDefault();
    const problem = passwordProblem(password, invite || {});
    if (problem) return setError(problem);
    if (password !== confirm) return setError("The passwords don't match.");
    setBusy(true);
    setError("");
    try {
      setDone(await acceptInvite(token, password));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <div className="w-full max-w-md space-y-5 rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-100 text-indigo-700">
            <KeyRound size={20} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Set your password</h1>
            {invite && <p className="text-sm text-slate-500">{invite.email}</p>}
          </div>
        </div>

        {!invite && !loadError && (
          <p className="text-sm text-slate-500" role="status">
            Checking the link…
          </p>
        )}

        {loadError && (
          <div className="space-y-3">
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {loadError}
            </p>
            <p className="text-sm text-slate-600">Ask HR for a new link.</p>
          </div>
        )}

        {done && (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-sm text-emerald-700" role="status">
              <CircleCheck size={18} aria-hidden="true" /> Your password is set.
            </p>
            <Link to={done.loginPath || "/login"} className="btn-primary w-full justify-center">
              Sign in
            </Link>
          </div>
        )}

        {invite && !done && (
          <form onSubmit={submit} noValidate className="space-y-4">
            <p className="text-sm text-slate-600">Hello {invite.name}. Choose a password: at least 8 characters, with letters and a number.</p>
            <div className="space-y-1">
              <label htmlFor="new-password" className="text-sm font-medium text-slate-700">
                New password
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-10 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShow((value) => !value)}
                  className="absolute inset-y-0 right-0 px-3 text-slate-500"
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="confirm-password" className="text-sm font-medium text-slate-700">
                Type it again
              </label>
              <input
                id="confirm-password"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary w-full justify-center" disabled={busy}>
              {busy ? "Saving…" : "Set password"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
