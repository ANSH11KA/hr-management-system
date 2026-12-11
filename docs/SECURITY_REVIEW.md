# Security review

Day 7, section D of docs/DAY7_PLAN.md. Code review plus tests, no database
and no running server (branch `day7`). Part 1 (step 3, 2026-12-09) covers
the first six items; part 2 (step 4) covers uploads, sensitive data, rate
limits, env, CORS, headers, audit coverage and npm audit.

Severity: **High** = an outsider or ordinary user gets data or access
they shouldn't, now. **Medium** = needs a second condition (a stolen
token, a weak setting) or makes an attack much easier. **Low** = hardening
or wrong behaviour without a data exposure. High and Medium are fixed;
Low is listed.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| S1 | High | `POST /api/auth/manager-login` had no rate limit. It checks the password of **any** account (HR and employees too) before checking for manager access, and answers a correct password for a non-manager with a different message ("only for manager accounts") than a wrong one. Unlimited password guessing against every account. | Fixed: the login limiter now covers both sign-in paths with one shared count per IP (`app.js`); `test/rateLimits.test.js` |
| S2 | Medium | A sign-in token stayed valid for up to 24 h after the password was reset (`resetPassword.js`) or set from an invite: someone holding an old token kept access. | Fixed: `User.passwordChangedAt`, set wherever a password is set; `protect` refuses tokens issued before it (401 "Your password was changed"). Existing users have no value, so nothing changes for them. `test/passwordChange.test.js` |
| S3 | Medium | No guard against MongoDB operators in JSON bodies (`{"x": {"$ne": null}}`). Every handler reviewed validates its fields (ids through `objectId`/`isId`, months, enums), so no exploitable filter was found, but one missed check would become an injection. | Fixed (defence in depth): any JSON body with a key starting with `$` is refused with 400 before the routes (`middleware/bodyGuard.js`); `test/bodyGuard.test.js` |
| S4 | Low (Days 1–6 bug) | Express 5 leaves `req.body` undefined when a request has no body. `PATCH /leaves/:id/approve` and `/reject` (they write `req.body.status`) and every handler that destructures `req.body` answered 500 instead of a 400. | Fixed with S3: `defaultBody` sets `{}` (the Express 4 behaviour) |
| S5 | Medium | Nothing checks `JWT_SECRET` at startup except that it is set when a token is used. `.env.example` has `change_me`; a short or copied production secret would let anyone sign tokens. | **Decided 2026-12-09, to build in step 4.** Deploy runbook: generate a new 32-byte random secret in the user's own PowerShell and set it on Render (the old value is not measured; everyone signs in again once), and confirm `NODE_ENV=production` on Render. The API then refuses to start in production when `JWT_SECRET` is missing or shorter than 32 characters. Development and tests are unaffected. |
| S6 | Low | Tokens last 1 day and can't be revoked one by one (no sign-out on the server; signing out only removes the token in the browser). Deactivation (checked on every request) and now a password change end them. | Listed |
| S7 | Low | No self-service "change my password"; the only reset is the server script. | On the after-deploy feature list (docs/DAY7_PLAN.md): a "Change my password" screen and an HR-sent password reset link |

S1 is also on production (main has the unlimited manager login): a hotfix
with only that change is on branch `hotfix-login-limit`, made from
`origin/main` (see docs/HANDOVER.md in the main folder).

## 1. Password hashing

bcrypt (`bcryptjs`), cost 10, in every place a password is set: invite
acceptance (`auth.js acceptInvite`), the reset script, the seed. New
employees get a random unusable hash until they use their invite (HR never
types a password). Unknown emails are compared against a dummy hash so the
response time doesn't reveal whether an account exists. Password hashes
are `select: false` on the User model and never returned. Rules for new
passwords: `inviteService.newPasswordError`. Cost 10 is the common default;
raising it to 12 is possible later (slower sign-ins, existing hashes keep
working).

## 2. JWT

- Signed with `JWT_SECRET`, HS256, payload `{ id }` only, `expiresIn: 1d`.
  `jsonwebtoken` 9 refuses `alg: none` and asymmetric algorithms with a
  string secret.
- `protect` reloads the user on every request: a deactivated account is
  refused immediately (401), and roles and permissions are read fresh, so
  a permission change applies on the next request.
- After a password reset or invite: now refused (S2).
- Secret per environment: `.env.development.local` and
  `.env.production.local` have separate `JWT_SECRET`s (CLAUDE.md), so a dev
  token doesn't work on production. Strength not checked (S5).

## 3. Changing your own role or permissions

- `userAccessService`: `assertNotSelf` refuses any change to your own
  roles, grants or denials (403), and `assertHolds` refuses giving a
  permission you don't hold yourself.
- `roleService`: you can't edit a role you hold.
- The last user who can manage roles can't be deactivated
  (`assertCanDeactivateUser`).
- Employee forms can't set `role`: create maps any value to employee or
  manager (never hr); update uses an allow-list without it.
- Tests: `accessRules.test.js`, `roleService.test.js`.

## 4. Mass assignment

No handler passes a request body straight into a create or update
(searched for `create(req.body)`, `Object.assign(doc, body)`, `$set: body`,
`new Model(body)`, spreads into writes). Bodies go through validators that
pick named fields (`validateHolidayInput`, `validateShiftInput`,
`parsePolicyInput`, `normaliseTemplate`, the payroll and leave rules).
Employee update: allow-list (phone, joining date, employee id, employment
type, work location, probation); organisation fields and managers only
through transfers (`employeeOrgLock.js`); salary refused. Identity
(`employee`, `requestedBy`, `actor`, `by`) always comes from `req.user` /
`req.employee`; the body ids that are read (`employeeId` for a review,
helper, DSC issue, salary assignment) are checked against the actor's
scope.

## 5. Reading another user's record by guessing an id

The role matrix (`test/roleMatrix.test.js`) proves who reaches each route;
this part checks what the handler does with the id. Every one of the 55
id routes a manager or an employee can reach was read. Each loads the
record and then checks ownership or team scope, answering 404 (or 403)
otherwise:

| Area | How the id is scoped |
|---|---|
| Employees, history, clearance, profile picture | `canSeeEmployee` / team scope / own record; clearance `accessOf`, can't clear your own exit |
| Attendance regularisations | cancel: filter includes `employee: own`; review: `reviewScope` + `assertCanReview*` |
| Holidays (optional) | the caller's own choice record |
| Leave | cancel: filter includes own employee; approve/reject: `assertCanReviewLeave` with the reviewer's reports, or the approval chain stage (`assertCanDecideStage`); ledger: `balanceScope` |
| Tasks, comments, attachments, helpers | `loadVisible` (task scope), plus `assertCanEdit/Reopen/Attach/AddHelper/ReviewTask/DeactivateTask`; progress and breakdown filter on `assignedTo`/helpers = own |
| Help requests | `helperDecision` / `helperProgress` (must be the helper), `assertCanCancel` (must be the requester), `assertCanReview` (team or HR, not a party) |
| DAR and its attachments | `darScope` + `inScope`; others' drafts are 404; `assertCanEdit`, `assertCanReviewReport`, `assertCanAttachToReport` |
| Payslips | `/payslips/me/:entryId/pdf`: only your own published entry (404 otherwise) |
| Notifications | filter includes the caller's inbox (`inboxFilter`) |
| Announcements, policies | `visibleTo(audience, employee)` unless the caller manages them |
| Performance reviews | `loadVisible`, `assertCanSelfAssess` / `assertCanEvaluate`; own record can't be evaluated or planned |
| DSCs | custody actions only by the holder or the person it is pending to (`own(employee, user)`) |

No route was found that returns or changes another person's record by id
without such a check. Answers for out-of-scope records are mostly 404, so
ids can't be probed.

## 6. Query injection through filters

- Query strings: Express 5's default parser doesn't build nested objects
  (`?status[$ne]=x` is the literal key `status[$ne]`), so query values are
  strings or arrays of strings; Mongoose casts them to the field's type.
- JSON bodies: refused if any key starts with `$` (S3). Handlers also
  validate ids and values before using them in filters (checked:
  `companyProfileService` proof document `isId`, payroll run `assertRunMonth`,
  carry-over `companyId`, every `objectId(...)` call).
- No `$where`, no `RegExp` built from input without escaping (search
  filters escape input before building a regex).
- `mongoose.sanitizeFilter` is not used: it would also wrap the app's own
  `$in`/`$gte` filters.

## Part 2 (step 4, 2026-12-11, branch `integration`)

Scope: everything added since part 1 (work breakdown, home dashboard,
forgot / change password, the account audit, `setUserEmail.js`,
`createFirstHr.js`, `setUserActive.js`, the 36 company routes that lost
`authorize("hr")`, `task_assignment.assign`, the permission-based client
guards, the OCR files served from our own site), plus uploads, headers,
CORS, rate limits, logs and npm audit.

| # | Severity | Finding | Status |
|---|---|---|---|
| S5 | Medium | (from part 1) no check of `JWT_SECRET` at startup | **Fixed**: `config/secretCheck.js`; with `NODE_ENV=production` the API logs "Refusing to start in production" (never the value) and exits 1 when `JWT_SECRET` is missing or under 32 characters. `test/jwtSecretCheck.test.js` starts the real process. |
| S6 | Low | (from part 1) tokens last 1 day; no server-side sign-out of one session | **Deferred** (after go-live): deactivation, a password change and an email change already end every session (`passwordChangedAt`); per-session revocation needs a token store. |
| S7 | Low | (from part 1) no self-service password change | **Done**: Forgot password (emailed code) and Change my password (docs/PASSWORD_RESET.md). |
| S8 | Low | Home calendar `?company=` was used in a filter without checking it is one valid id (a list became an implicit `$in`, an invalid one a 500/400 from casting). Organisation scope only, holidays only. | **Fixed**: `objectId()` check, 400 "Company isn't valid." (`dashboard/services/overview.js`) |
| S9 | Low | Employee documents and profile pictures were stored with the extension of the uploaded file's name (the type itself was checked). Not exploitable: files are served only with their checked MIME type, `nosniff`, and the sign-in token in a header. | **Fixed**: extension from the checked MIME type, as `uploadFactory.js` does (`middleware/employeeUpload.js`) |
| S10 | Low | The client (Vercel) sent no security headers: it could be framed by another site (clickjacking). | **Fixed**: `client/vercel.json` sends `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (no camera, microphone or location; the app uses none). A Content-Security-Policy is **deferred** (it needs testing with the OCR workers, WebAssembly and the Google Fonts link). |
| S11 | Low | A request from a not-allowed origin is answered 500 and logged as an error with a stack (`cors` callback error). No data leaks; the log is noisy. | Listed |
| S12 | Low | npm audit (production dependencies): **no High or Critical.** Server: 2 moderate, `mongodb` driver < 7.9 (GHSA-c5cf-gf4q-92vj, OIDC sign-in only; this app signs in with a password, so not reachable) through `mongoose` 9.12.2. Client: 2 moderate, `minimatch` through `nodemon`, which is listed in the client's dependencies but is never bundled. | **Deferred** (after go-live): raise `mongoose` to 9.13.x with a full test and smoke run; move `nodemon` out of the client's dependencies. |

Checked and found in order:

- **Routes**: 317 routes. The 6 public ones (sign-in, manager sign-in,
  invite look-up / use, forgot-password request / confirm) and the 5
  signed-in-only ones (`/auth/me`, change password, leave types, two
  postal-code look-ups) are exactly the listed ones in
  `test/routeGuards.test.js`; every other route has `protect` and a
  permission. The 36 company routes keep `organization.company.manage`
  (33) or `.approve` (3); the built-in roles' role matrix is unchanged.
- **Bodies**: work breakdown (`workEntryRules.js` validates every field,
  ids through `objectId`), dashboard (`date`, `month` checked; S8),
  password routes (email, code, password checked; same answer for unknown
  emails), account scripts (email format, refusals). `$` keys are refused
  for every route (S3).
- **Uploads**: JPG, PNG, WEBP, PDF only; 5 MB per file; random names;
  served only through signed-in controllers with the stored MIME type
  (S9).
- **Rate limits**: sign-in (both pages, one count), invite, reset request
  (IP and email), reset check (IP and email), change password (per
  verified user), DSC reveal; production values pinned by
  `test/rateLimits.test.js`.
- **Headers / CORS**: helmet on the API; CORS in production allows only
  `CLIENT_URL` (no localhost); client headers S10.
- **Errors and logs**: 5xx answers say only "Server error"; the logger
  redacts passwords, tokens, reset codes, salaries, Aadhaar, PAN, bank and
  DSC secrets (`test/logger.test.js`); the account audit stores who, what
  and when, never a password or code; the three account scripts print ids,
  counts and the database name only.
- **Client guards**: screens and routes decide by permissions; the server
  checks the same codes, so a hidden button is never the only protection
  (`test/clientRoleChecks.test.js`).
- **OCR files**: served from our own site with their licence files; no
  request to an outside host for OCR.
- **Outgoing requests**: one. The company bank form's IFSC look-up
  (`organization/services/ifscLookup.js`) calls Razorpay's public IFSC
  directory (`IFSC_LOOKUP_URL`, default `https://ifsc.razorpay.com`, or
  `off`). Only the IFSC code is sent, after `validateIfsc` (so no other
  text reaches the URL); 4-second timeout; answers cached; a failure only
  asks the user to type the bank by hand. Postal data is local.
  (Corrected 2026-12-11: an earlier line here said the server makes
  none.)
