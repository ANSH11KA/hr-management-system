import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowLeft, CircleCheck, KeyRound, MailCheck } from "lucide-react";

import api, { errMsg } from "../api";
import PasswordField from "../components/auth/PasswordField";
import { PASSWORD_HINT, fieldsOf, passwordProblem } from "../components/auth/passwordRules";

// Public: /forgot-password (?from=manager from the manager sign-in page).
// 1. the email -> a 6-digit code goes to that account's own email
// 2. the code and a new password
// The server answers the same for any email (docs/PASSWORD_RESET.md).
const RESEND_SECONDS = 60;

export default function ForgotPassword() {
  const location = useLocation();
  const [params] = useSearchParams();
  const signIn = params.get("from") === "manager" ? "/manager-login" : "/login";

  const [step, setStep] = useState("email"); // "email" | "code" | "done"
  const [email, setEmail] = useState(location.state?.email || "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [sentNote, setSentNote] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [loginPath, setLoginPath] = useState(signIn);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const askCode = async (event) => {
    event?.preventDefault();
    const address = email.trim();
    if (!address || !/^\S+@\S+\.\S+$/.test(address)) return setErrors({ email: "Enter the email address of your account." });
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.post("/auth/password-reset/request", { email: address });
      setSentNote(data.message);
      setStep("code");
      setCode("");
      setWait(RESEND_SECONDS);
    } catch (err) {
      setErrors({ email: fieldsOf(err).email || errMsg(err) });
    } finally {
      setBusy(false);
    }
  };

  const reset = async (event) => {
    event.preventDefault();
    const next = {};
    if (!/^\d{6}$/.test(code.trim())) next.code = "Enter the 6-digit code from the email.";
    const problem = passwordProblem(password, { email });
    if (problem) next.password = problem;
    else if (password !== confirm) next.confirm = "The passwords don't match.";
    if (Object.keys(next).length) return setErrors(next);
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.post("/auth/password-reset/confirm", { email: email.trim(), resetCode: code.trim(), password });
      setLoginPath(data.loginPath || signIn);
      setStep("done");
    } catch (err) {
      const fields = fieldsOf(err);
      setErrors(fields.password ? { password: fields.password } : { code: errMsg(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-surface-subtle p-4">
      <div className="w-full max-w-md space-y-5 rounded-xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
            {step === "done" ? <CircleCheck size={20} aria-hidden="true" /> : <KeyRound size={20} aria-hidden="true" />}
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-ink">{step === "done" ? "Password changed" : "Forgot password?"}</h1>
            <p className="text-label text-ink-muted">
              {step === "email" && "We'll email you a 6-digit code."}
              {step === "code" && <span className="break-all">{email.trim()}</span>}
              {step === "done" && "Sign in with your new password."}
            </p>
          </div>
        </div>

        {step === "email" && (
          <form onSubmit={askCode} noValidate className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="reset-email" className="block text-label font-semibold text-ink-label">
                Email of your account
              </label>
              <input
                id="reset-email"
                type="email"
                autoComplete="username"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={errors.email ? "true" : undefined}
                aria-describedby={errors.email ? "reset-email-error" : undefined}
                placeholder="name@company.com"
                className="field-control h-10 w-full"
              />
              {errors.email && (
                <p id="reset-email-error" role="alert" className="text-label font-medium text-error">
                  {errors.email}
                </p>
              )}
            </div>
            <button type="submit" className="btn-primary w-full justify-center" disabled={busy}>
              {busy ? "Sending…" : "Send code"}
            </button>
          </form>
        )}

        {step === "code" && (
          <form onSubmit={reset} noValidate className="space-y-4">
            <p role="status" className="flex gap-2 rounded-md bg-accent-50 px-3 py-2 text-label text-ink">
              <MailCheck size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
              <span>{sentNote}</span>
            </p>
            <div className="space-y-1">
              <label htmlFor="reset-code" className="block text-label font-semibold text-ink-label">
                6-digit code
              </label>
              <input
                id="reset-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={code}
                // Digits only, first 6 (a pasted "246 810" or "Code: 246810" works too).
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                aria-invalid={errors.code ? "true" : undefined}
                aria-describedby={errors.code ? "reset-code-error" : undefined}
                className="field-control h-10 w-40 font-mono tracking-[0.3em]"
              />
              {errors.code && (
                <p id="reset-code-error" role="alert" className="text-label font-medium text-error">
                  {errors.code}
                </p>
              )}
            </div>
            <PasswordField label="New password" value={password} onChange={setPassword} error={errors.password} hint={PASSWORD_HINT} />
            <PasswordField label="Type it again" value={confirm} onChange={setConfirm} error={errors.confirm} />
            <button type="submit" className="btn-primary w-full justify-center" disabled={busy}>
              {busy ? "Saving…" : "Set new password"}
            </button>
            <div className="flex flex-wrap items-center justify-between gap-2 text-label">
              <button type="button" onClick={() => askCode()} disabled={busy || wait > 0} className="font-semibold text-accent hover:text-accent-hover disabled:text-ink-muted">
                {wait > 0 ? `Send a new code (${wait}s)` : "Send a new code"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep("email");
                  setErrors({});
                }}
                className="font-semibold text-accent hover:text-accent-hover"
              >
                Use a different email
              </button>
            </div>
          </form>
        )}

        {step === "done" && (
          <div className="space-y-4">
            <p role="status" className="text-ui text-ink">
              Your password is changed, and any device that was signed in has been signed out. We've emailed you a note about it.
            </p>
            <Link to={loginPath} className="btn-primary w-full justify-center">
              Sign in
            </Link>
          </div>
        )}

        {step !== "done" && (
          <Link to={signIn} className="inline-flex items-center gap-1.5 text-label font-semibold text-accent hover:text-accent-hover">
            <ArrowLeft size={14} aria-hidden="true" /> Back to sign in
          </Link>
        )}
      </div>
    </div>
  );
}
