# Forgot password and Change my password

Decided 2026-12-11. Free email plan for now; SMS may follow, so delivery sits behind one small interface.

## Screens

- Sign-in pages (`/login` and `/manager-login`): "Forgot password?" under the password field opens `/forgot-password` (from the manager page `?from=manager`, so "Back to sign in" returns there).
  1. Email of the account, "Send code". The answer is always the same: "If that email belongs to an active account, a 6-digit code is on its way to it. It works for 10 minutes."
  2. The 6-digit code, the new password twice (show/hide), "Set new password". "Send a new code" (after 60 seconds) and "Use a different email".
  3. Done: "Sign in".
- Account menu (bottom of the side menu): "Change password" opens `/change-password`: current password, new password, the new password again. This session stays signed in; every other one is signed out.
- Errors show under their field (`fields` from the API) or above the button. No browser pop-ups.

## API

| Route | Who | What |
|---|---|---|
| `POST /auth/password-reset/request` `{ email }` | public | sends a code to that account's own email if it is active; always the same 200 answer |
| `POST /auth/password-reset/confirm` `{ email, resetCode, password }` | public | the code and a new password; one 400 answer for every failed check |
| `POST /auth/change-password` `{ currentPassword, newPassword, confirmPassword }` | signed in | own account only (`req.user`); answers a new token for this session |

No permission is needed: each acts only on the caller's own account. `test/routeGuards.test.js` lists them on purpose. Code: `server/src/modules/auth/{controllers/password.js,services/passwordService.js,services/accountChannel.js,models/AccountAudit.js}`.

## Rules

- Code: 6 digits (`crypto.randomInt`), 10 minutes, single use, at most 5 wrong tries; then it is dead and a new one is needed. A new request replaces the previous code. Stored on the user: only an HMAC-SHA256 of the code (keyed with `JWT_SECRET` and the user id: a leaked hash can't be tried offline without the secret), its expiry and the wrong tries (`resetCodeHash`, `resetExpiresAt`, `resetAttempts`, all `select: false`).
- Unknown email, inactive account, wrong, expired, used or dead code: the same message ("That code isn't right, or it has expired. …"). A password that breaks the rules gets its own message (only once the code is right), and doesn't use up a try.
- Password rules: the invite's (`inviteService.newPasswordError`: 8–128 characters, letters and a number, not the email or first name), and not the current password.
- On success (reset or change): the new bcrypt hash, `passwordChangedAt` = now (older sessions get 401, `middleware/auth.js`), `mustSetPassword` false, the reset code and any invite link cleared, an `AccountAudit` entry (collection `accountaudits`, which also records sign-in email changes and the first HR account made by script), and the "Your HRMS password was changed" email.
- Change my password: a wrong current password is 400 (not 401, which would sign the client out). The response carries a new token; the page stores it.
- HR or a manager can't use these routes on someone else: the change acts on `req.user` only (a `userId` or `email` in the body is ignored), and a reset needs the code from that person's own mailbox.

## Delivery

`accountChannel.js`: `{ name, send({ user, subject, text }) }`. Today `emailChannel`, through the notifications' transport (`emailTransport.js`): SMTP only on production with `EMAIL_TRANSPORT=smtp`; everywhere else the log transport, which logs the masked address, the subject and the length, never the text. An SMS channel later implements the same `send`. Account messages ignore notification preferences. The send happens after the answer, so a slow mail server doesn't change the timing.

On hrms_dev nobody can read a code (log only, by design). The full reset is checked by `test/passwordResetCode.test.js` and by smoke (`Password` section), which plants a known code's hash on its own throwaway account.

Timing: asking for a code does the same work whether or not the email belongs to an active account (one lookup, one code made and hashed, one conditional update that matches nothing when there's no active account); the email and the audit entry are sent after the answer and never awaited. Tested in `test/passwordResetCode.test.js` (same calls for a real, unknown and inactive email; the answer comes even when the email never finishes sending).

### Trying it on the dev site (hrms_dev)

`scripts-dev/setDevResetCode.mjs` sets a code you choose on one hrms_dev account. It refuses any database not named exactly `hrms_dev` (before and after connecting), takes only the email as an argument, asks for the 6-digit code twice at a hidden prompt, never prints or logs it, and stores only its hash (10 minutes, 0 tries).

1. On the dev site, "Forgot password?", the account's email, "Send code" (this sets a random code you can't read).
2. In your own PowerShell: `cd C:\NestBestCompProj\hrms-join\server`, then `node --env-file=.env.development.local scripts-dev/setDevResetCode.mjs <email>`, and type your code twice.
3. Back on the page, enter that code and a new password. ("Send a new code" would replace yours.)

Never on production: it is in `scripts-dev/`, not deployed as a script, and it refuses every database but hrms_dev.

## Never stored or logged

Codes and passwords: not in responses, logs or audit entries. The logger redacts the keys `resetCode`, `resetCodeHash`, `codeHash`, `password`, `newPassword`, `currentPassword`, `confirmPassword`, and text like "code is 123456" (`test/passwordResetCode.test.js`). The request log has no bodies.

## Rate limits (`config/rateLimits.js`, production values pinned in `test/rateLimits.test.js`; production can only tighten)

| Limit | Per | Counts | Default (15 minutes) |
|---|---|---|---|
| `RATE_LIMIT_RESET_REQUEST_MAX` | IP | every code request | 10 |
| `RATE_LIMIT_RESET_REQUEST_ACCOUNT_MAX` | email | every code request | 5 |
| `RATE_LIMIT_RESET_CHECK_MAX` | IP | failed code checks | 20 |
| `RATE_LIMIT_RESET_CHECK_ACCOUNT_MAX` | email | failed code checks | 10 |
| `RATE_LIMIT_PASSWORD_CHANGE_MAX` | user | failed changes | 5 |

Per-email and per-user keys are hashed (`config/rateLimitKeys.js`). The per-user key is used only when the token's signature is valid (`JWT_SECRET`, as `protect` checks it); a missing, forged or expired token counts against the IP. So a forged token carrying someone's user id can't use up that person's limit (tested). The limiter's memory is per server process (one Render instance).

Logger: the reset-code text patterns match only exactly 6 digits after "resetCode", "reset code" or "otp" (`:` or `=`), or after "code is". Other numbers stay readable, e.g. MongoDB's "code: 11000" or "E11000" (tested).

## Deploy

See `docs/DAY7_PLAN.md`, deploy step 9 (SMTP) and the check before go-live: `npm run prod -- src/scripts/listPlaceholderEmails.js` (reads only) lists active accounts whose email looks like a placeholder. Each needs a real, working email first.
