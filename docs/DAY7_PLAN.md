# Day 7 plan: integration, testing, security, performance, documentation, deployment readiness

Scope: make the system ready to deploy. Nothing is deployed and production
is never touched during Day 7; the deployment itself follows the runbook
(I) later, run by a person.

Status: paused after step 3 on 2026-12-09 for UI redesign stage 1
(branch `ui-redesign`). Resumes with step 4 (security review part 2).

## A. Integration

One continuous story in smoke:dev on hrms_dev:
company profile -> organisation structure -> role and permissions ->
create employee -> attendance -> leave -> task -> DAR -> performance
review -> payroll run -> payslip. Each stage uses what the previous one
created.

## B. Role matrix

Generate a table of every API route with the expected result for HR,
manager, employee, a custom role with one extra permission, and no token.
Test all of them. Fail the test suite if any route lacks
requirePermission (list deliberate public routes explicitly).

Expected access:

| Area | HR | Manager | Employee |
|---|---|---|---|
| Organisation | yes | restricted | no |
| Employees | HR | team | own profile |
| Attendance | all | team | own |
| Leave | all | assigned approvals | own |
| Tasks and DAR | all permitted | team | own |
| Payroll | authorised HR only | none | own payslip |
| Reports | organisation | team | own |

## C. API checks per module

Modules: login, employees, organisation, transfers, attendance, leave,
tasks, DAR, payroll, notifications. For each: status codes, validation
errors per field, duplicate requests (double submit must not create two
records or pay twice), pagination, filtering, sorting.

## D. Security review

Written up as docs/SECURITY_REVIEW.md with findings by severity; fix High
and Medium, list Low:

- password hashing
- JWT (expiry, secret per environment, what happens after password reset
  or deactivation)
- a user changing their own role or permissions
- fields a client can set that it shouldn't (mass assignment)
- reading another user's record by guessing an id, for every module
- query injection through filters
- file uploads (real type check, size, path, download access)
- sensitive data in responses, logs and audit entries
- rate limits
- env handling
- CORS allow-list for the real frontend origin
- security headers
- audit log coverage
- npm audit for server and client

## E. Database

- Index review against real queries.
- A read-only script (dry run only) that reports orphaned references,
  duplicates and missing required fields.
- Transaction rollback tests.
- A backup and restore drill from hrms_dev into a scratch database, then
  drop the scratch database.
- Say what backups the Atlas tier in use actually gives.

## F. Performance at about 1,000 employees

- Seed a separate database hrms_perf (never hrms_dev or production) with
  a year of attendance and leave.
- Time the employee list, attendance and leave reports, dashboards and a
  full payroll run; show slow queries and fix them.
- Check concurrent requests.
- Report client bundle sizes and split large ones.

## G. Frontend

- Headless browser pass over every main page for the three roles at 1366
  and 390 px wide: console errors, failed requests, loading, empty and
  error states, protected routes.
- Fix the 54 old lint errors.
- A manual test checklist per role, for the user to click through.

## H. Documentation (docs/)

Architecture, database schema, API reference, roles and permissions, HR
policy settings (leave, attendance, payroll), admin/HR guide, manager
guide, employee guide.

## I. Deployment runbook (docs/DEPLOY.md)

In exact order, each production command dry run first:

1. backup
2. environment variables for Render and Vercel (names only, no values)
3. new production keys, including a new `JWT_SECRET`: generate 32
   random bytes in your own PowerShell and set it on Render (the old
   value isn't measured; everyone signs in again once). Confirm
   `NODE_ENV=production` on Render. From Day 7 the API refuses to start
   in production when `JWT_SECRET` is missing or under 32 characters
   (security review S5)
4. merge
5. every migration and init script from all days, including
   `init:permissions` on production, dry run first (Day 7 adds
   `payroll.own.read` to the manager default role: managers get "My
   Salary"; the dry run should show hr 76, manager 41, employee 29)
   - with the work breakdown (docs/WORK_BREAKDOWN.md): the dry run of
     `init:permissions` shows hr 78, manager 43, employee 30, then
     `npm run prod -- src/scripts/migrateTaskStepsToWorkEntries.js --dry-run`
     and, if the counts look right, the same without `--dry-run`. It
     converts the old one-level task steps into breakdown entries (one per
     step, the full original kept), so nothing is lost when the new
     breakdown replaces the old window. Production had 5 steps on 2 tasks
     on 2026-12-08, and more can be added once hotfix-task-steps is live,
     so run it after this deploy. It prints counts and ids only; skipped
     steps stay visible under "Earlier steps"; running it again only adds
     steps not converted yet
   - then the breakdown plans (docs/WORK_BREAKDOWN.md, "Plans"):
     `npm run prod -- src/scripts/migrateWorkEntryStatus.js --dry-run`,
     and if the counts look right the same without `--dry-run`. It marks
     every breakdown without a status as Done (doneAt = its last change,
     doneBy = who added it) and gives it position 0; it prints counts only
     and running it again changes nothing. Run it after
     `migrateTaskStepsToWorkEntries.js`, so the steps it converts get a
     status too
   - before Forgot password goes live (docs/PASSWORD_RESET.md): every
     active production account needs a real, working email, since a reset
     code goes only to the email on the account. Run
     `npm run prod -- src/scripts/listPlaceholderEmails.js` (reads only:
     prints email, name, role and why it looks like a placeholder, e.g.
     @demo.com) and give each listed account a real email first.
     `scripts-dev/setDevResetCode.mjs` is a dev-only test tool (refuses any
     database but hrms_dev); it is never run on production
6. second HR account
7. permission grants
8. cron jobs
9. SMTP (you create the free email-service account and paste its values
   into Render yourself; names only here): `EMAIL_TRANSPORT=smtp`,
   `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` (true only for port 465),
   `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` (an address the service lets you
   send from). Real email goes out only with `NODE_ENV=production` on the
   production database; otherwise the API logs "Using the log transport"
   and why. Leave every `RATE_LIMIT_*` unset on Render. Verify after
   deploy with one test email: on the live sign-in page, "Forgot
   password?" with your own account's email; the code should arrive within
   a minute (then you may ignore it: the password stays as it is). If it
   doesn't, the Render log shows "Account message failed" with the SMTP
   error (never the code)
10. CORS and API base URL checks
11. post-deploy verification
12. rollback steps

## Decisions (2026-12-07)

1. Day 6 (steps 10 to 23) is finished first, then Day 7 in the proposed
   order.
2. Production is on the same Atlas cluster as hrms_dev, so nothing heavy
   runs on Atlas. hrms_perf, hrms_restore_drill and hrms_test live on a
   local MongoDB (single-node replica set rs0, so transactions work).
   mongodb-memory-server may be used for the rollback tests. The Atlas
   tier (and so its backups) is to be confirmed by the user.
3. Playwright and autocannon are added as devDependencies; the user
   installs the MongoDB Database Tools.
4. Scheduling: one script, src/scripts/runDailyJobs.js, runs every job in
   a fixed order (missed punch, leave credits, expiry reminders, DAR /
   task / policy reminders). Each job is isolated so one failure doesn't
   stop the rest; it prints a summary line per job and takes --dry-run
   and --only. A protected endpoint runs the same thing, guarded by a
   long random JOB_TOKEN from env (rejected when unset). The runbook
   documents two ways to trigger it daily at 01:00 IST (a Render Cron
   Job, or a scheduled GitHub Actions workflow calling the endpoint);
   the user chooses at deploy. Nothing is scheduled now.

## After deploy: features (not built in Day 7)

Decided 2026-12-09; build only after the Day 7 deployment.

1. "Change my password" screen for every signed-in user (current
   password, new password twice; sets `passwordChangedAt`, so other
   sessions end). Security review S7.
2. HR sends a password reset link to an employee (one-use, expiring, like
   the invite link; only a hash of the token stored). Security review S7.
3. Self-host the Inter font (client/public) instead of the Google Fonts
   link in client/index.html. UI redesign stage 1 kept the link
   (2026-12-09).
