# Deploy runbook

The one document for deploy day: the `integration` branch going live on
Render (API), Vercel (website) and MongoDB Atlas (database `hrms`).
Rehearsed on 2026-12-11 against a local copy of production. Steps in this
order; do not skip ahead.

**Who**: **you** = the developer, in your own PowerShell or the hosting
dashboards; **HR** = the company's HR person, in the app. Claude never runs
anything on production.

> **Known gap, rated High (found 2026-12-11): uploaded files are not kept
> on Render.** Employee documents and photos, company documents, policy
> files, DAR and task attachments are stored on the API server's own disk
> (`server/private_uploads/`). Render's disk is wiped on every deploy,
> restart and spin-down, so **files uploaded in production are lost each
> time** (their records stay and point at missing files) until storage is
> fixed. The folder is fixed in the code; no persistent disk is set up.
> First job after go-live (docs/DAY7_PLAN.md, "Deferred to after
> go-live"). Until then, tell HR to keep their own copy of anything they
> upload.
>
> **Fix built (branch `file-storage`, 2026-12-12):** files are kept in the
> database itself (GridFS), within a storage budget. See "File storage in
> the database" at the end of this document; until it is deployed, the
> gap above stands.

**Every production script**: run from `C:\NestBestCompProj\hrms-join\server`
(or wherever `integration` is checked out, with `.env.production.local`)
as `npm run prod -- src/scripts/<script>.js ...`. It prints the database
name and asks you to type it: type `hrms`. Always `--dry-run` first, read
the counts, then the same command without `--dry-run`. Before the prompt it
also prints the branch and whether it is `origin/main`; on a WARNING
("this is NOT origin/main" or local changes), check out `main` and pull
first unless you mean to run that code.

## Before the deploy

### 1. Fresh production backup (you)

```powershell
cd C:\NestBestCompProj\hrms-join\server
npm run prod -- src/scripts/backupDatabase.js
```

- Reads only. Writes `C:\hrms-backups\hrms-<yyyy-mm-dd-hhmm>`.
- Good result: the folder name and a count per collection (59 collections
  on 2026-12-11). Note the folder name: the rollback (step 14) uses it.
- The backup of 2026-12-11 17:32 was for the drill only. Take a new one
  right before the deploy.

### 2. Environment variables (you, in the dashboards; names only here)

**Render, the API web service** (Environment):

| Name | Value / rule |
|---|---|
| `NODE_ENV` | `production` (required: real email, strict CORS, the secret check) |
| `MONGO_URI` | the Atlas connection string for database `hrms` (already set) |
| `EXPECTED_DB_NAME` | `hrms` (the API refuses any other database) |
| `JWT_SECRET` | **new** in step 3: at least 32 characters, or the API won't start |
| `CLIENT_URL` | the Vercel address, e.g. `https://<project>.vercel.app` (comma-separated if several; no trailing slash) |
| `EMPLOYEE_DATA_KEY` | **copy from `server/.env.production.local`**, only after the key check below shows 0 under "neither" |
| `COMPANY_DATA_KEY` | **copy from `server/.env.production.local`**, same condition |
| `DSC_SECRET_KEY` | **a new key**, the same value on Render and in `server/.env.production.local` (the one in the file wasn't a valid key; see below) |
| `DAR_REVIEW_HOURS`, `DAR_REOPEN_HOURS` | as today (optional) |
| `EMAIL_TRANSPORT`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | step 11 |
| `LOG_LEVEL` | optional, default `info` |
| `IFSC_LOOKUP_URL` | optional; unset = Razorpay's public IFSC directory, `off` = no look-up |
| `FILE_STORAGE` | `database` (branch `file-storage` and later; the production default, set it anyway). `local` would put files back on Render's wiped disk |
| `FILE_STORAGE_BUDGET_MB` | branch `file-storage` and later: the most all uploaded files may take, in MB (default 250; see "File storage in the database") |
| `JOBS_AUTORUN` | branch `daily-jobs` and later: leave unset (on in production); `off` stops the automatic daily jobs (step 12). Anything but `on`/`off` stops the API from starting |

**The three data keys.** Until now Render had none of them (only
`MONGO_URI`, `JWT_SECRET` and `CLIENT_URL`), which is why saving a PAN,
bank account, voter ID, passport or driving licence on the live site
failed with a server error, company bank accounts and signatory PANs
couldn't be saved, and DSC secrets were refused. The few encrypted values
in production were written with the keys in your local
`server/.env.production.local`, so Render gets the same keys:

1. Check first (you; reads only; prints counts, never values or keys),
   from `hrms-join\server` with `integration` checked out:
   ```powershell
   npm run prod -- src/scripts/checkDataKeys.js
   ```
   Good result: **0 under "neither" on every row** (on the copy of
   2026-12-11: 3 values in all, 1 employee PAN and 2 old Aadhaar numbers,
   all opening with `EMPLOYEE_DATA_KEY`; no company or DSC values).
   **Done on production on 2026-12-12: 0 under "neither" for every
   field.** The same check showed that `DSC_SECRET_KEY` in the local
   production file is **not a valid base64 32-byte key**.
2. Copy `EMPLOYEE_DATA_KEY` and `COMPANY_DATA_KEY` from
   `server/.env.production.local` into Render yourself (never into chat
   or another file). Copy them exactly; no new keys for these two.
3. `DSC_SECRET_KEY`: generate a new key in your own PowerShell (the same
   command as for `JWT_SECRET` in step 3) and put that one value both on
   Render and in `server/.env.production.local`, replacing the invalid
   one. Nothing is lost: no DSC secret is stored in production yet (the
   check showed 0 on all three DSC rows). Run the check again afterwards:
   it should say `DSC_SECRET_KEY set (valid)`.
4. (For any later check.) If any row shows a number under "neither",
   **stop and don't set the keys**: some values were written with another key, which has to be
   found first. If a company row opens only under "fallback", leave
   `COMPANY_DATA_KEY` unset (or give it the same value as
   `EMPLOYEE_DATA_KEY`), since once it is set the code no longer tries
   `EMPLOYEE_DATA_KEY` for company fields.

Changing `JWT_SECRET` (step 3) makes no stored data unreadable: nothing is
encrypted with it.

**Do not set on Render**: any `RATE_LIMIT_*` (production limits are fixed
in the code and can only be tightened), `DEMO_PASSWORD`, `HRMS_TARGET`,
`HRMS_PROD_CONFIRMED`, `DB_PROFILE`.

**Vercel, the website project** (Settings, Environment Variables,
Production): `VITE_API_URL` = the Render API address ending in `/api`,
e.g. `https://<service>.onrender.com/api`. It is built into the site:
after changing it, redeploy.

**Vercel build settings** (Settings, Build and Deployment):

- **Root Directory: `client`**
- **Build Command: `npm run build`** (set it explicitly; not `vite
  build`). Only `npm run build` runs the `prebuild` step that copies the
  OCR reader's files into `public/ocr/`; that folder is git-ignored, so
  with `vite build` the site ships without them and "Read from file"
  fails. Check after the deploy: step 8, the OCR line.

### 3. New `JWT_SECRET` (you)

In your own PowerShell (the value is shown only to you; paste it into
Render, never into chat or a file):

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

Set it as `JWT_SECRET` on Render. Everyone signs in again once. Good
result: the API starts; with a missing or short value the Render log shows
"Refusing to start in production" and the deploy fails, which is the
intended protection.

## The deploy

### 4. Merge (you)

On deploy day, open a pull request from `integration` into `main` on
GitHub and merge it yourself (decided 2026-12-11). Render and Vercel deploy `main`.
Good result: both dashboards show the new deploy as live; the Render log
shows `Database: hrms (expected hrms)` and "API running".

### 5. Permissions first (you)

```powershell
npm run prod -- src/scripts/initializePermissions.js --dry-run
npm run prod -- src/scripts/initializePermissions.js
```

Right after the deploy: until this runs, HR and managers can't assign
tasks to others and the work breakdown is closed to everyone.
Good result (rehearsed): 86 permissions; hr 79 (+3), manager 44 (+4),
employee 30 (+1); a second run changes nothing.

### 6. Data migrations (you), in this order, each dry run first

| # | Script | Good result (rehearsed 2026-12-11) |
|---|---|---|
| 1 | `src/scripts/linkDefaultRoles.js` | 0 accounts to link |
| 2 | `src/scripts/migrateAadhaarLast4.js` | **2 employees** still have the full Aadhaar number; afterwards only the last 4 digits are kept. Second run: 0 |
| 3 | `src/scripts/migrateHolidays.js` | drops the old index `unique_holiday_date`; "Every holiday has a company" |
| 4 | `src/scripts/migrateTaskStepsToWorkEntries.js` | 5 steps on 2 tasks become 5 breakdowns (more if steps were added since); second run: 0 to convert |
| 5 | `src/scripts/migrateWorkEntryStatus.js` | 0 to change |

Each prints counts only. If a count is very different from the table,
stop and look before the real run.

### 7. Real emails on every active account (you)

```powershell
npm run prod -- src/scripts/listPlaceholderEmails.js
```

Reads only. On the copy of 2026-12-11: **3 active accounts with a
placeholder email (@demo.com), all with an employee profile: the only HR
account and 2 employees.** For each, with the real address:

```powershell
npm run prod -- src/scripts/setUserEmail.js <old-email> <real-email> --dry-run
npm run prod -- src/scripts/setUserEmail.js <old-email> <real-email>
```

Good result: the dry run shows the old and new sign-in email, that the
account's sessions end, and that no notice goes to a placeholder address.
Forgot password works only once an account has a real email.

## After the deploy

### 8. Post-deploy checklist (you, then HR)

Open the live site at 1366 px wide and on a phone:

- [ ] `/login` and `/manager-login` load; "Forgot password?" shows under the password
- [ ] sign in as HR: Dashboard, Employees, Attendance, Leave requests, All Tasks, Daily Reports, Announcements, Company Profile, Roles, User Access open without errors
- [ ] All Tasks: "Assign Task" is there (permissions ran); open a task's breakdown
- [ ] the account menu (bottom of the side menu) shows Profile and Change password
- [ ] Company Profile, a document: "Read from file" reads a PDF (the OCR files load from the site itself)
- [ ] sign in as a manager (`/manager-login`) and an employee: their own menus, Attendance check-in screen, My Leaves
- [ ] the browser's developer tools, Network tab: no request to `localhost`, every API call goes to the Render address
- [ ] Render log: no "Blocked CORS origin" for the live site's address
- [ ] Create employee: the Education, Contact (two emergency contacts) and Experience tabs open; a certificate dropped in a qualification is read and suggests values, filling nothing until "Fill" (step 10b)
- [ ] as an employee, Profile shows "Contacts, education and experience"; as a manager, a report's record shows none of it

### 9. Second HR account (HR)

Employees, "Create employee" for the second HR person (real email), send
the invite link; they set their own password. Then User Access, give them
the HR role. Two HR accounts means one can always restore the other's
access. Details: "Handover to the company" in docs/DAY7_PLAN.md.

### 10. Permission grants (later, not on deploy day)

**Decided 2026-12-11: nobody gets these on day one.** They are granted
later, to people the company names.

Not given to anyone by default: `payroll.manage`, `payroll.approve`,
`salary.read`, `salary.manage`, `organization.company.approve`,
`dsc.secret.read`, `performance.review.finalise`. For each person the
company names:

```powershell
npm run prod -- src/scripts/grantPermission.js <email> <permission> --reason "why"
npm run prod -- src/scripts/grantPermission.js --list <permission>
```

Good result: the grant is listed and recorded in the access audit.

### 10a. Simple payroll (HR, when payroll starts)

Payroll has two modes per company (Payroll, Settings). Every company
starts in **statutory** mode; nothing changes until someone with
`payroll.manage` switches.

- **Simple payroll**: a fixed monthly salary, less approved unpaid leave
  (a half day counts half), calendar days of the month, whole rupees. No
  PF, ESI, professional tax, LWF or TDS, and no statutory rules to verify,
  so a run can be approved without them. Salaries are entered as a monthly
  amount (kept as 12 times that a year). Payslips are titled "Salary slip"
  and say "No statutory deductions (PF, ESI, professional tax, TDS) are
  applied."
- **Deduct absences without leave**: a separate switch, **off** for every
  company, in either mode. Off: only approved unpaid leave is deducted;
  working days with no attendance and no leave are listed in the run as
  "not deducted" (HR can add a deduction line). **Change from before:**
  statutory runs used to deduct absences automatically; turn this on for
  a company that wants that.
- Each run keeps the mode it was calculated in. Approval is refused if
  the mode or the absences switch changed after the calculation
  ("Recalculate first"). A run calculated before this release and not yet
  approved must be recalculated once.
- Smallest setup: person A with `payroll.manage`, `salary.manage`,
  `salary.read`; person B with `payroll.approve`, `salary.read` and
  `salary.manage` (B sets A's salary: nobody sets their own). Grants as
  in step 10.

Check after switching: Payroll, Settings shows "Payroll mode: Simple
payroll" and the change with your name in the history; a run's page shows
the plain note; an employee's My Salary shows the monthly salary and the
note.

**Before the first pay run on production (you; reads only):** check that
every active employee has a company. An employee with no company is on no
company's Salaries list and in no pay run.

```powershell
npm run prod -- src/scripts/countEmployeesWithoutCompany.js
```

It prints counts only (no names): active and probation employees in all,
with a company, with no company, and with a company that no longer
exists. Good result: **0 with no company** (and no "company no longer
exists" line). Otherwise HR sets the company on each such record:
Employees, Employee Transfers, Correct a mistake (it asks what was wrong,
and the change is kept in the employee's history). Payroll, Salaries also
says how many active employees have no company when a company's list is
empty. Run the check again until it shows 0.

Later move to statutory payroll, at a month boundary after the last
locked simple month: verify the PF, ESI, PT and LWF rules (Statutory
rules), set each employee's PF / ESI status, UAN and work location with a
state, add salary revisions from the switch month (the annual CTC then
includes employer PF), start entering TDS, then switch the mode. Locked
salary slips keep their simple mode.

### 10b. Education, emergency contacts and experience (HR)

What changed, for HR:

- **Create employee** has Education as tabs: High School, Intermediate,
  Vocational, Graduate, Post Graduate, Doctorate, Post Doctorate (each
  with its own fields and certificate; none required; "Education not
  applicable" to skip them), Certifications (name, issued by, dates,
  number, file) and Resume (one file: a new one replaces the old, which
  is deleted; the employee can also replace or remove their own from
  Profile, and HR gets a bell notice). The same tabs are on Employees,
  Edit, Background. Records saved before keep their levels ("Secondary"
  and "Higher" education show as High School and Intermediate). It also has two
  emergency contacts under Contact (the first required; the two numbers
  must differ and neither can be the employee's own), and a new
  **Experience** tab: a "Fresher" tick, previous employers (no salary
  field) with an optional experience letter, and two official references
  (the first required unless Fresher).
- **Certificate reader**: dropping a certificate in a qualification reads
  it in the browser and suggests the details. Nothing is filled until HR
  presses Fill; guessed values start unticked; a warning shows when the
  name on it isn't the employee's. Tables printed in boxes read worst
  (tested 2026-12-12: 34 of 36 values right on five made-up layouts; the
  two misses were in a boxed table).
- **Employees, Edit, Background tab**: these sections are viewed and
  edited there with their own Save. The record's own Save no longer
  touches them.
- **Who sees them**: HR and the employee only. Managers no longer see
  education, emergency contacts or previous employment in their reports'
  records (they could before). Nothing from them is logged.
- **Employees can update their own emergency contacts** from Profile; HR
  users get a bell notice naming the employee (not the contacts). Email
  for it is off by default (preference "Employee record changes made by
  employees").

Nothing to run: no migration and no new permission. Records saved before
show their one emergency contact and last company, marked "Recorded before
the new form", until HR saves the Background tab once (which completes and
replaces them). Contacts, the fresher tick, employers and references are
stored encrypted with `EMPLOYEE_DATA_KEY`, like the other sensitive fields.

Certificates and experience letters are uploaded files: **the High gap at
the top applies to them too** (lost on every Render restart until storage
is fixed). Tell HR to keep their own copies.

### 11. Email (SMTP) (you)

Create the free email-service account yourself and enter on Render:
`EMAIL_TRANSPORT=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` (`true`
only for port 465), `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`. Render
redeploys. Test: on the live sign-in page, "Forgot password?" with your
own account's email. Good result: the code arrives within a minute (you
may ignore it; the password stays as it is). If not, the Render log shows
"Account message failed" with the SMTP error (never the code).

### 12. Daily jobs (branch `daily-jobs` and later: automatic, free)

No Render Cron Job is needed. The API runs the three daily jobs itself:
about 20 seconds after it starts (on the free plan, the first visit after
a sleep starts it), then every hour while it is awake. Each job runs once
per India-time day once it succeeds; a failed one is tried again at the
next hourly check. A lock per job and day means a job never runs twice at
the same time, also with several API copies. Every job is safe to run
again and catches up missed days, so a late run still gives the right
result. A day when nobody opens the app gets no run, and needs none.

| Job | What it does |
|---|---|
| Leave credits | monthly earned leave (**nothing until HR sets the leave policy start date** on the Leave policy page) and comp-off for days worked on a weekly off or holiday |
| Missed check-outs | flags past days with a check-in and no check-out |
| Expiry reminders | bells 30, 15 and 7 days before DSC, registration and document expiry |

HR (anyone with `notification.jobs.run`) sees them on **Profile, Jobs**:
for each job, where it stands today, the last run (automatic or by whom,
what it did, or why it failed), earlier runs, and a **Run now** button.
Leave credits show a plain warning while no leave policy start date is
set, because until then no earned leave is credited. DAR, task, policy and announcement reminders are on the same
page and run only by hand.

- Setting: `JOBS_AUTORUN`, unset = on with `NODE_ENV=production`, off
  elsewhere (development servers, smoke runs and tests never write on
  their own). Set `off` on Render only to stop the automatic runs.
- A failure is logged as "Job failed" with the job, day and kind of error
  only (never the message, which may hold personal data); the message is
  on the page.
- The scripts (`npm run jobs:leave-credits`, `jobs:missed-punch`,
  `reminders:expiry`, each with `-- --dry-run`) still work by hand.

Check after the deploy (HR): Profile, Jobs, "The daily jobs run by
themselves"; within a minute of the first visit each daily job shows
"Done for today", last run "automatically".

### 12a. Later: DigiLocker (nothing built)

Pulling certificates straight from DigiLocker is **not built**. It needs
either approval as a DigiLocker requesting partner (an application to
DigiLocker / MeitY, with the company's details and a stated purpose) or a
paid provider that already has that approval. Decide which before any
work starts; until then HR uploads certificates and the reader suggests
the details.

### 13. Handover

"Handover to the company" in docs/DAY7_PLAN.md: the HR account's real
email (step 7), HR sets their own password by Forgot password, the second
HR account (step 9), managers and employees by invite link, and your
developer access removed or reduced. Tell the company in writing that the
three data keys stay known to you until the data is re-encrypted with new
keys.

## 14. Rollback

**Code only** (something on the new pages is wrong; the data is fine).
About 5 minutes, nothing lost.

- Render: the API service, Events (or Deploys), the deploy before this
  one, Rollback.
- Vercel: the project, Deployments, the production deployment before this
  one, the menu, Promote to Production.
- The older code then meets the new permissions: **copying or editing a
  role on the Roles page fails** ("unknown permission") until the new
  code is back. Everything else works.

**Data too** (only if a migration went wrong). Everything entered after
step 1's backup is lost: only with the company's agreement. About 15
minutes; the restore itself took 4.6 seconds for production's size in the
drill.

1. Roll the code back as above, so nothing writes meanwhile.
2. In your own PowerShell, with the Atlas connection string typed in
   place of `<connection string>` (never in chat or a file) and step 1's
   folder:
   ```powershell
   mongorestore --uri "<connection string>" --nsInclude "hrms.*" --drop C:\hrms-backups\hrms-<yyyy-mm-dd-hhmm>
   ```
3. Sign in on the live site and check the main lists.

## Later deploys

### Release 2 (branch `release-2`, 2026-12-12)

`release-2` joins: celebrations (below), simple payroll (step 10a), the
employee form's education (as tabs by level, with certifications and the
resume), emergency contacts and experience (step 10b), file storage in the
database ("File storage in the database", at the end), the daily jobs
run by the API itself (step 12), and the note on an empty Payroll,
Salaries list (step 10a). Deploy it once, instead of merging the branches
separately. No migration.

Rehearsed on 2026-12-12 against a local copy of production (backup
`hrms-2026-12-12-1707`, 61 collections, 352 documents) with the
release-2 code and `NODE_ENV=production`. The steps, in order:

1. **Backup** (step 1). Note the folder name.
2. **Environment** (Render, step 2): `FILE_STORAGE` = `database`,
   `FILE_STORAGE_BUDGET_MB` = `250`. Leave `JOBS_AUTORUN` unset (on in
   production). Nothing else changes.
3. **Merge** `release-2` into `main` (step 4). Good result: the Render log
   shows `Database: hrms (expected hrms)`, "Daily jobs: automatic runs
   are on" and "API running".
4. **Permissions** (step 5), from a checkout of `main`, dry run first:
   ```powershell
   npm run prod -- src/scripts/initializePermissions.js --dry-run
   npm run prod -- src/scripts/initializePermissions.js
   ```
   Good result (rehearsed): 87 in the catalogue, **1 created,
   `award.manage`**; hr 80 (+1), manager 44 (+0), employee 30 (+0); 0
   accounts linked. A second run: 0 created, 0 updated, +0 -0 on every
   role. The database then holds 88 permission records: the 87 plus
   `payroll.org.read`, retired on Day 6 (it became `salary.read`).
   Nobody holds it and no page offers it; it is harmless and can be
   removed later.
5. **Files from before** (reads only):
   `npm run prod -- src/scripts/countMissingFiles.js`. Rehearsed: 9
   referenced, all 9 missing (1 profile photo, 7 company documents, 1
   policy PDF): they were on Render's disk. HR uploads them again from
   their own copies.
6. **Daily jobs** (step 12): about 20 seconds after the API starts, all
   three run by themselves. Rehearsed: leave credits 0 (no leave policy
   start date is set in production, so no earned leave until HR sets
   it), missed check-outs **3 old days marked** "missed punch" (the
   day's status is unchanged and nobody is notified; tell HR, they are
   early test check-ins), expiry reminders 0. A restart the same day runs
   nothing again. Leave the jobs on from day one.
7. **Checks** (you, then HR): step 8, the Celebrations checks below, the
   file storage checks (upload, restart the service, open the file
   again), and Profile, Jobs: each daily job "Done for today", run
   "automatically". Rehearsed: the main pages for HR, a manager and an
   employee open without errors at 1366 px and on a phone. Five HR pages
   scroll sideways on a phone (Leave balances, Leave policy, Company
   Profile, Holidays, the first step of Create employee); they did so
   before this release.
8. **HR, before the first pay run** (step 10a): set the leave policy
   start date; set the company on every active employee (rehearsed:
   **10 of 10 had none**), then
   `npm run prod -- src/scripts/countEmployeesWithoutCompany.js` until it
   shows 0.

Size: the rehearsed copy took 5.85 MB on disk with its indexes, against
512 MB on the free Atlas plan; with the 250 MB file budget it stays well
under it.

### Celebrations and awards (branch `celebrations`, 2026-12-12)

Birthdays and work anniversaries on the dashboard and calendar, the
Recognition card, the Profile switch and awards list, and the HR Awards
page. Same order as above, only the steps that apply:

1. **Backup** (step 1).
2. **Environment**: no changes. No new variables, no new keys.
3. **Merge** `celebrations` into `main` (step 4); Render and Vercel deploy.
4. **Permissions again** (step 5): the feature adds one permission,
   `award.manage` (give, change and withdraw awards), HR by default.
   ```powershell
   npm run prod -- src/scripts/initializePermissions.js --dry-run
   npm run prod -- src/scripts/initializePermissions.js
   ```
   Good result: **87 permissions (+1); hr 80 (+1), manager 44 (+0),
   employee 30 (+0)**. Until this runs, HR gets "Forbidden" on the Awards
   page and has no Awards menu item; everything else works.
5. **Data**: no migration. Three new collections, created by the API on
   first use: `awards` and `awardaudits` (the first award) and
   `celebrationwishes` (the first "Send wishes" / "Congratulate"; one per
   sender, person and day). Every
   employee's birthday is shown until they switch it off on their Profile
   (no stored value means shown).
6. **Checks** (you, then HR):
   - [ ] Dashboard: Celebrations and Recognition cards load (empty is fine);
         "See all" opens Updates, Celebrations (everyone signed in).
   - [ ] Celebrations: Today, Recognition, Coming up, Past awards; photos
         show for people with a profile photo, initials otherwise.
   - [ ] Calendar: B (birthday) and W (work anniversary) tags in the legend.
   - [ ] Profile: "Show my birthday to colleagues" switch and "My awards".
   - [ ] HR: Updates, Awards; give an award; it shows on the dashboard and
         the winner gets a bell notification. Withdraw it if it was a test.

**Rollback**: code only, as in step 14. The older code ignores the award
records and the birthday switch; the Roles page "unknown permission"
problem from step 14 applies to `award.manage` too.

## File storage in the database (branch `file-storage`, 2026-12-12)

Fixes the High gap at the top. Every upload (employee photos and
documents, company documents, policy PDFs, daily report and task
attachments) is kept in the app's own MongoDB with GridFS: two
collections, `uploads.files` and `uploads.chunks`, created on the first
upload. Files survive deploys, restarts and spin-downs, and every database
backup holds them. No new account or card is needed.

**The guard: a storage budget.** All files together may take at most
`FILE_STORAGE_BUDGET_MB` (default 250 MB). HR sees the space used on
User access ("File storage"); from 70% a strip above every page tells HR;
a file that would go past the budget is refused with a plain message and
nothing of it is kept, so files can never fill the database and stop the
rest of the app. Choose the value from the Atlas plan: the free M0 plan
holds 512 MB for everything, so check the data's own size first (Atlas,
the cluster, Collections, or step 1's backup) and keep data plus budget
well under the plan, with room to grow. The default 250 MB suits data
under about 150 MB. JPEG and PDF files hardly compress: count them at full
size.

**What fits in 250 MB** (rough): profile photos are made smaller in the
browser (512 px, JPEG) and take 30 to 120 KB each (a 4000x3000 test photo
became 38 KB), so 1,000 photos take about 60 MB. A scanned PDF or phone
photo of a document is typically 0.3 to 1 MB: about 200 to 600 documents
in the rest. Each file may still be up to 5 MB, so at worst about 50 such
files fill it.

1. **Backup** (step 1). From this release on, backups hold the files too:
   a backup grows by the size of the stored files (tested: 3.0 MB of
   files added 3.0 MB to the backup folder; mongodump does not compress).
   Keep enough room under `C:\hrms-backups`.
2. **Environment** (Render): `FILE_STORAGE` = `database`,
   `FILE_STORAGE_BUDGET_MB` = your chosen number. A wrong value stops the
   API from starting (it says which).
3. **Merge** `file-storage` (step 4); Render and Vercel deploy. No new
   permission, no migration.
4. **Files from before** were on Render's disk and are already gone or go
   at the next restart. Count them (you; reads only; counts, never names):
   ```powershell
   npm run prod -- src/scripts/countMissingFiles.js
   ```
   Each row shows records with files and how many files are missing. The
   records stay; where such a file would open the app says "File
   missing, please upload again." Tell HR to upload those from their own
   copies.
5. **Checks** (you, then HR):
   - [ ] User access shows "File storage", "Kept in the app's database".
   - [ ] Upload a document (a task file is quickest), open it.
   - [ ] Render, the API service, Manual Deploy, Restart service; open
         the same file again: it is still there (this is the fix).
   - [ ] Employees, Edit, Documents: choose a photo; after Save the photo
         shows and the File storage numbers went up by well under 1 MB.

**Rollback**: code only, as in step 14. The older code looks for files on
Render's disk, so files uploaded after this deploy show as missing until
the new code is back; nothing is deleted from the database.

**Moving later** to an S3-style service or a mounted disk: one new adapter
in `server/src/shared/storage/` and a copy with
`src/scripts/copyStoredFiles.js --from database --to <new> --dry-run`
(then without `--dry-run`); the records don't change.
