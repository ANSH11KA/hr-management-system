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

1. backup: **a fresh production backup right before the real deploy**
   (you, in your own PowerShell, from `server/`):
   `npm run prod -- src/scripts/backupDatabase.js`, type `hrms` when asked.
   It reads only and writes `C:\hrms-backups\hrms-<yyyy-mm-dd-hhmm>`. The
   backup of 2026-12-11 17:32 (`hrms-2026-12-11-1732`) was only for the
   restore drill; don't deploy on it
2. environment variables for Render and Vercel (names only, no values)
3. new production keys, including a new `JWT_SECRET`: generate 32
   random bytes in your own PowerShell and set it on Render (the old
   value isn't measured; everyone signs in again once). Confirm
   `NODE_ENV=production` on Render. From Day 7 the API refuses to start
   in production when `JWT_SECRET` is missing or under 32 characters
   (security review S5)
4. merge
5. every migration and init script from all days. **`init:permissions`
   comes first, right after the deploy** (dry run, then the real run):
   until it runs, HR and managers can't assign tasks to others, because
   the code checks `task_assignment.assign`, which only `init:permissions`
   adds to their roles (2026-12-11). Then the rest, including the notes
   below. The order rehearsed on a copy of production (2026-12-11), each
   `npm run prod -- <script> --dry-run` first, then without it:
   1. `src/scripts/initializePermissions.js`: hr 79 (+3), manager 44 (+4),
      employee 30 (+1); 86 permissions
   2. `src/scripts/linkDefaultRoles.js`: 0 to link
   3. `src/scripts/migrateAadhaarLast4.js`: **2 employees still have the
      full Aadhaar number** on production; it keeps the last 4 digits
   4. `src/scripts/migrateHolidays.js`: drops the old index
      `unique_holiday_date`; every holiday already has a company
   5. `src/scripts/migrateTaskStepsToWorkEntries.js`: 5 steps on 2 tasks
      become 5 breakdowns
   6. `src/scripts/migrateWorkEntryStatus.js`: 0 to change (the steps
      converted in 5 already have a status)
   A second run of each changed nothing. `init:permissions` on production, dry run first (Day 7 adds
   `payroll.own.read` to the manager default role: managers get "My
   Salary"; the dry run should show hr 76, manager 41, employee 29)
   - with the work breakdown (docs/WORK_BREAKDOWN.md): the dry run of
     `init:permissions` shows hr 79, manager 44, employee 30 (it was 78,
     43, 30 before custom roles added `task_assignment.assign`,
     2026-12-11), then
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
     @demo.com, and under each the `setUserEmail.js` command to use) and give
     each listed account a real email with it first (see "Handover to the
     company" below).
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
12. rollback steps (rehearsed 2026-12-11 on a local copy of production,
    `hrms_restore_drill`):
    - **Code only** (the usual case: something on the new pages is wrong,
      the data is fine). About 5 minutes, no data lost.
      - Render: the API service, **Events** (or Deploys), the last deploy
        before this one, **Rollback** (or "Redeploy" of that commit).
      - Vercel: the project, **Deployments**, the last production
        deployment before this one, **⋯ → Promote to Production** (Instant
        Rollback).
      - What the older code meets in the database: the extra permissions
        that `init:permissions` added (`task_assignment.assign`,
        `work_breakdown.*`) are unknown to it, so **copying or editing a
        role on the Roles page fails** with "unknown permission" until the
        new code is back; everything else works. Work breakdowns, cleared
        Aadhaar numbers and the dropped holiday index don't trouble it.
    - **Data too** (only if a migration went wrong). Everything entered
      after the backup is lost, so take this only with the company's
      agreement. About 15 minutes in all; the restore itself took 4.6
      seconds for production's size (59 collections, 338 documents) in
      the drill.
      1. Roll the code back as above first, so nothing writes meanwhile.
      2. In your own PowerShell (never in chat or a file), with the
         production connection string from Atlas typed in place of
         `<connection string>` and the folder of step 1's backup:
         `mongorestore --uri "<connection string>" --nsInclude "hrms.*" --drop C:\hrms-backups\hrms-<yyyy-mm-dd-hhmm>`
         (`--drop` replaces each collection with the backup's copy).
      3. Sign in on the live site and check the main lists.

## Handover to the company

Who does what is in brackets. Every production script runs through
`npm run prod -- ...` (it prints the database name and asks you to type it),
`--dry-run` first, and asks you to type the database name once more before it
changes anything. Nothing here sets, prints or stores a password or a code;
every change is in the account audit (`accountaudits`).

### This deployment (production already has an HR account)

1. **The HR account gets the HR person's real email** (you).
   `npm run prod -- src/scripts/listPlaceholderEmails.js` lists the
   accounts with placeholder emails and prints the command for each. Then:
   `npm run prod -- src/scripts/setUserEmail.js <current-email> <real-email> --dry-run`,
   read it, and run it again without `--dry-run` (you type the database
   name and the new email again). It ends every session of that account,
   cancels an unused invite link and Forgot password code, changes the
   employee profile's personal email only if it was the old sign-in email,
   and, when email is set up and the old address isn't a placeholder,
   sends a short notice to the old address. It works for any role, so do
   the same for every other listed account.
2. **SMTP test email** (you): step 9 of the deploy runbook above, with your
   own account's email on "Forgot password?". The code should arrive
   within a minute.
3. **HR sets their own password** (the HR person): on the live sign-in page,
   "Forgot password?", their email, the 6-digit code from their mailbox,
   and a new password. Nobody else sees the code or the password; every
   older session of that account ends. You never learn it.
4. **HR creates the second HR or owner account** (HR): Employees, "Create
   employee" for that person (with a real email), share the invite link
   with them, then User access (`/access/users`) to give them the HR role.
   Two HR accounts means one can always restore the other's access.
   Note (2026-12-11): an HR given the role this way has the same 79
   permissions, side menu and sign-in page (`/login`) as an account-type
   HR, and the server and every screen treat them the same (fixed
   2026-12-11: the screens use `client/src/utils/accountRoles.js`, the
   server's rule; the same holds for an employee given the Manager role,
   who signs in at `/manager-login`).
5. **HR creates managers and employees** (HR): "Create employee" for each,
   and the invite link to the person; each sets their own password from it.
   Nobody gets a password from HR or from you.
6. **Your developer access is removed or reduced** (you, with the company):

   | What you have | How it is removed or reduced |
   |---|---|
   | The production database (the Atlas login in `server/.env.production.local`) | Transfer the Atlas project to the company; they delete or rotate your database user. Then delete `server/.env.production.local` from your computer. Without it no `npm run prod` script (`resetPassword.js`, `grantPermission.js`, `setUserEmail.js` ...) can reach production. |
   | `JWT_SECRET` | The company sets a new one on Render (32 random bytes). Everyone signs in again once. |
   | `EMPLOYEE_DATA_KEY`, `COMPANY_DATA_KEY`, `DSC_SECRET_KEY` | **These stay known to you until the data is re-encrypted with new keys.** They can't simply be replaced: the stored Aadhaar, PAN, bank and DSC data is encrypted with them and would be unreadable. Re-encrypting needs a script that doesn't exist yet. **Tell the company this in writing at handover.** |
   | Render, Vercel, GitHub | Transfer each to the company's account, or remove yourself, or keep read-only access only. |
   | The free email-service account | Transfer it, or the company changes its password and its SMTP key on Render. |
   | Your own app account on production, if any | Deactivate it: `npm run prod -- src/scripts/setUserActive.js <your-email> --deactivate --dry-run`, then without `--dry-run` (works with or without an employee profile; ends its sessions at once). HR can also use Deactivate on the Employees page if it has a profile. Removing the HR role on User access works only when it was given there; an account created as HR keeps it, so deactivate instead. |

   Until the database user and the three data keys are dealt with, you can
   still read or change production data. Say so plainly at handover.

### Alternative: the existing HR account has no employee profile

When `listPlaceholderEmails.js` shows the HR account with "employee
profile: no", the real HR person can't mark attendance or apply for leave
from it, and nothing adds a profile later. Instead:

1. SMTP and the test email (step 2 above).
2. (You, signed in as the existing HR account, as today) "Create employee"
   for the real HR person with their real email (this makes their employee
   profile), and give the invite link to them only.
3. (You) User access: give that new account the HR role.
4. (The HR person) set their password from the invite link and sign in at
   `/login`.
5. (You, once the HR person confirms they can sign in) deactivate the old
   placeholder HR account:
   `npm run prod -- src/scripts/setUserActive.js <old-hr-email> --deactivate --dry-run`,
   then without `--dry-run`. Its sessions end at once. It is refused if it
   would leave no active account able to manage roles, so the new HR must
   already have the HR role. (No screen does this for an account without
   an employee profile yet.)
6. Then steps 4 to 6 above.

Which to prefer: if the existing HR account already has an employee
profile, keep it and give it the real email (main path). If it has none,
use this alternative, so the HR person gets a profile for their own
attendance and leave.

### Fresh installation (an empty production database)

1. `init:permissions` on production, dry run first, then for real.
2. SMTP set on Render, and the test email (step 9 above).
3. `npm run prod -- src/scripts/createFirstHr.js <real-email> --name "First Last" --employee-id <ID> --joining-date YYYY-MM-DD --dry-run`,
   then the same without `--dry-run`. It refuses while any active HR
   account exists, for a placeholder email, and until `init:permissions`
   has run. The account gets a random password nobody knows.
4. Then steps 3 to 6 above.

**Does the first HR need an employee profile?** Only for their own
attendance (check in and out) and leave: those need an employee profile;
everything HR manages works without one. Give `--employee-id` and
`--joining-date` to `createFirstHr.js` to make it with the account (HR
completes the rest on the Employees page). Without them the account has
no profile, and today no screen or script can add one to an existing
account later. The existing production HR account: check on the Employees
page whether it has a profile; if not, the same applies.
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
4. Add an employee profile to an existing account (e.g. an HR account
   made without one), so that person can mark attendance and apply for
   leave. Today only `createFirstHr.js --employee-id` makes one, and only
   together with a new account (2026-12-11).
5. A screen (User access) to deactivate or reactivate any account, with or
   without an employee profile, like `scripts/setUserActive.js` does
   (2026-12-11).
6. OCR: one Tesseract worker per page, reused between files, instead of a
   new one for each file (a second read would be faster) (2026-12-11).
7. OCR: straighten tilted pages before reading (Tesseract's page
   orientation detection, or a deskew step) (2026-12-11).
8. Read-only access to company profiles: an `organization.company.read`
   permission and a read-only mode of the company screens, which today are
   edit forms. Until then `organization.company.manage` is the only way to
   see them, and it also allows editing (noted on the Roles page)
   (2026-12-11).
9. A read-only employee directory for custom roles: today the server lists
   every employee only with `employee.update` (`employee.read` alone is a
   manager's team), so a read-only organisation-wide role such as a
   Director sees no Employees page. E.g. an `employee.org.read`
   permission for the organisation list without editing (2026-12-11).
10. Profile: hide "My team's history" when the person has no team (today
    it shows, empty, for anyone with `employee.read` and no
    `employee.update`, e.g. a Director) (2026-12-11).

## Deferred to after go-live (fast track, 2026-12-11)

Left out of the Day 7 fast track on purpose. Each is a known gap with its
reason; none blocks the deploy.

| From | Left out | Why it can wait |
|---|---|---|
| Step 4 (S6) | Signing out one session on the server (token store) | Deactivation, a password change and an email change already end every session; tokens last 1 day |
| Step 4 (S10) | Content-Security-Policy on the client | Needs testing with the OCR workers, WebAssembly and the Google Fonts link; the other headers are set |
| Step 4 (S11) | A not-allowed origin gets 403 instead of 500 | No data leaks; only a noisy log line |
| Step 4 (S12) | `mongoose` 9.12 → 9.13 (moderate driver advisory, OIDC only) and `nodemon` out of the client's dependencies | Not reachable in this app; a dependency bump right before the deploy needs its own full test and smoke run |