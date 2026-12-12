# Fresh install: new accounts, new empty database, all-new keys

This is for setting the HRMS up for the company on its **own** GitHub,
MongoDB Atlas, Render and Vercel accounts, with an empty database and
keys that have never been used before. Nothing comes over from the
current set-up except the code.

Every step below was tried on 2026-12-12 in a drill on an empty local
database, with the API running as Render runs it (`NODE_ENV=production`,
variables set by the host, newly generated keys). The drill passed on
both `main` and `release-2` (35 checks each); the results are under
"What the drill found" at the end.

> **Deploy a version that includes file storage.** `main` (as of
> 2026-12-12) still saves uploads to the server's own disk, and Render
> wipes that disk at every deploy, restart and spin-down, so uploaded
> photos and documents would be lost. File storage in the database is on
> `release-2`. Merge `release-2` into `main` first (step G3), or deploy
> `release-2` itself. The `FILE_STORAGE` lines below apply from then on.

**Who** is one of:

- **Owner**: the company person who owns the accounts and pays for them.
- **Admin**: whoever sets the system up. This can be the owner, or a developer the owner invites.
- **HR**: the first HR person.

**Never paste** a key, password or connection string into chat, email,
a ticket or a file in the repository. Put each value only in the
dashboard field it belongs to, and in a password manager.

---

## 0. Before you start (Admin)

- On the Admin's computer: Node 22, Git, and the MongoDB Database Tools (`mongodump`, `mongorestore`) for backups.
- A password manager where the owner keeps every value made below.
- The HR person's real, working email address. Placeholder addresses (for example `@example.com`, `@demo.com`, `test@`) are refused.
- An email-sending (SMTP) account for the company's domain, or a transactional email service. **This is needed before HR can sign in for the first time**: the first password is set with "Forgot password?", which sends a code by email (step S1).

## 1. Make the new keys (Admin)

There are four keys. Make each one fresh, on your own computer, and never
reuse a value from the current set-up. Each is 32 random bytes written
as base64, which comes out as 44 characters.

In PowerShell:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

Or with Node, on any system:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Run it once per key and save each value in the password manager under its name.

| Name | What it protects | Rule |
|---|---|---|
| `JWT_SECRET` | sign-in sessions | at least 32 characters, or the API refuses to start in production. Changing it later signs everyone out; no data is lost |
| `EMPLOYEE_DATA_KEY` | PAN, bank account, passport and other sensitive employee fields | exactly 32 bytes in base64. **Never change it once data is stored**, or those fields can no longer be read |
| `COMPANY_DATA_KEY` | company bank accounts, signatory PAN and Aadhaar | same rule. If it is left unset, `EMPLOYEE_DATA_KEY` is used instead; setting it later breaks values already saved, so set it now |
| `DSC_SECRET_KEY` | DSC token passwords, e-KYC PINs, download keys | same rule. It has no fallback: unset means those secrets can't be stored |

Check: each value is 44 characters long and ends in `=`. The four values are all different.

## 2. GitHub (Owner, then Admin)

| # | Who | Step | Check |
|---|---|---|---|
| G1 | Owner | Create the company's GitHub organisation and a **private** repository (for example `hrms`). Invite the Admin with write access. | The Admin can open the repository. |
| G2 | Admin | Push the code. Clone the current repository, add the new one as a remote, then push `main` (and `release-2` if it isn't merged yet): `git remote add company <new url>` then `git push company main`. Push only branches; never push a `.env` file or a backup folder. Both are git-ignored, so `git status` must show neither. | The new repository shows the code. It has no `.env.*.local` file, only the two `.env.example` files. |
| G3 | Admin | If `release-2` isn't in `main` yet, merge it there through a pull request in the **new** repository and review it there. | `server/src/shared/storage/` exists on `main`. |
| G4 | Owner | Settings, Branches: protect `main` (pull request required, no force-push). | A direct push to `main` is refused. |

**Repository history is clean** (checked on 2026-12-12, all 333 commits
on every branch):

- No `.env` file other than the two `.env.example` files was ever committed.
- No private key, cloud token or real connection string was ever committed.
- Every database address in the history is a placeholder: `cluster.mongodb.net` in `.env.example` with `<user>:<password>`, or `example.net` in tests.
- The only key-like lines are made-up test values and `YOUR_GENERATED_KEY` / `change_me` in `.env.example`.

So the history can go to the new repository as it is.

## 3. MongoDB Atlas (Owner, then Admin)

| # | Who | Step | Check |
|---|---|---|---|
| A1 | Owner | Create the Atlas organisation and a project (for example `HRMS`). Invite the Admin as Project Owner. | The Admin sees the project. |
| A2 | Admin | Create a cluster. The free M0 plan works to start with (see "Plan limits"). For India use region **Mumbai (ap-south-1)**, and put Render in Singapore, the nearest Render region. | The cluster shows "Active". |
| A3 | Admin | Database Access, Add New Database User. Choose password authentication with a generated password, saved in the password manager as `MONGO_PASSWORD`. Under "Specific Privileges" give `readWrite` on database **`hrms`** only, not "Atlas admin". | The user is listed with `readWrite@hrms`. |
| A4 | Admin | Network Access. Render's free and starter services have no fixed address, so add `0.0.0.0/0`, protected by the strong password from A3. Also add the Admin's own address while running the set-up scripts, and remove it afterwards. | Both entries are listed. |
| A5 | Admin | Connect, Drivers: copy the connection string. Put in the password, and add the database name **`hrms`** after the host: `mongodb+srv://<user>:<password>@<cluster host>/hrms?retryWrites=true&w=majority`. Save it as `MONGO_URI`. | The string ends in `/hrms?...`. |

**The database must be named `hrms`.** The code sends real email only
from a database with that name; on any other name, password-reset codes
and notices are only logged.

There is nothing to create inside the database: the API and the two
scripts in step 5 create every collection and index they need.

## 4. Render, the API (Owner, then Admin)

| # | Who | Step | Check |
|---|---|---|---|
| R1 | Owner | Create the Render workspace and invite the Admin. Connect it to the company's GitHub organisation. | The repository can be picked in Render. |
| R2 | Admin | New, Web Service, from the repository. Branch `main`, **Root Directory `server`**, Runtime Node, Build Command `npm ci`, Start Command `npm start`, region Singapore. Node 22 comes from `engines` in `server/package.json`. | The service is created. The first deploy may fail until R3 is done. |
| R3 | Admin | Environment: set the variables in the table below, then Manual Deploy. | The log shows the database name `hrms` and no "Refusing to start". Opening `https://<service>.onrender.com/api/auth/me` answers 401 `Not authorized`, which means the API is up and needs a sign-in. |

**Render, the API web service, Environment:**

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGO_URI` | from A5 |
| `EXPECTED_DB_NAME` | `hrms` (the API then refuses any other database) |
| `JWT_SECRET` | new, from step 1 |
| `EMPLOYEE_DATA_KEY` | new, from step 1 |
| `COMPANY_DATA_KEY` | new, from step 1 |
| `DSC_SECRET_KEY` | new, from step 1 |
| `CLIENT_URL` | the Vercel address from V2, for example `https://<project>.vercel.app`; several addresses go comma-separated, with no trailing `/`. Set it after V2, then redeploy |
| `FILE_STORAGE` | `database` |
| `FILE_STORAGE_BUDGET_MB` | `250` on the free M0 plan (see "File storage budget") |
| `JOBS_AUTORUN` | leave unset: the daily jobs then run by themselves in production (step 9) |
| `EMAIL_TRANSPORT`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | step S1 |
| `LOG_LEVEL` | optional; `info` is the default |
| `DAR_REVIEW_HOURS`, `DAR_REOPEN_HOURS` | optional |
| `IFSC_LOOKUP_URL` | optional; leave unset for the public IFSC look-up, or set `off` |

**Do not set on Render:** `HRMS_TARGET`, `HRMS_PROD_CONFIRMED`,
`DEMO_PASSWORD`, `DB_PROFILE`, any `RATE_LIMIT_*`,
`PAYROLL_ALLOW_UNVERIFIED_RULES` or `DATA_GOV_IN_API_KEY`. They are for
development only, or they only loosen rules.

## 5. Vercel, the website (Owner, then Admin)

| # | Who | Step | Check |
|---|---|---|---|
| V1 | Owner | Create the Vercel team and invite the Admin. Read "Plan limits": company use needs the Pro plan. | The Admin can import projects. |
| V2 | Admin | Add New, Project, the repository. **Root Directory `client`**, Framework Vite, **Build Command `npm run build`** (set it explicitly: only this runs the step that copies the OCR reader's files), Output `dist`. Environment variable `VITE_API_URL` = `https://<service>.onrender.com/api`. Deploy. | The site opens on `/login`. |
| V3 | Admin | Put the Vercel address in Render's `CLIENT_URL` (R3) and redeploy the API. If you add a custom domain later, add it to `CLIENT_URL` too. | In the browser's developer tools, Network tab, the sign-in page calls the Render address and the Render log has no "Blocked CORS origin". |

`VITE_API_URL` is built into the site. After changing it, redeploy on Vercel.

## 6. Email (Admin)

| # | Who | Step | Check |
|---|---|---|---|
| S1 | Admin | On Render: `EMAIL_TRANSPORT=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` (`true` only for port 465), `SMTP_USER`, `SMTP_PASS` (from the email service), `EMAIL_FROM` (for example `HRMS <hr@company.in>`). Redeploy. | Test it after step 7, with HR's own "Forgot password?". If no code arrives, the Render log shows "Account message failed" with the reason, never the code. |

Real email goes out only when all three hold: `NODE_ENV=production`, the database is named `hrms`, and every SMTP variable is set.

## 7. Database set-up: permissions and the first HR (Admin)

These two scripts run once, from the Admin's computer, against the new database.

1. In `server/`, create a **new** `server/.env.production.local` with only
   the new values: `MONGO_URI`, `EXPECTED_DB_NAME=hrms`, the four keys and
   `NODE_ENV=production`. Never copy the old file. It is git-ignored;
   delete it when the set-up is done, or keep it in the password manager
   only.
2. Run `npm ci` in `server/`.
3. Permissions and roles. Do a dry run first, then the real run:

   ```bash
   npm run prod -- src/scripts/initializePermissions.js --dry-run
   npm run prod -- src/scripts/initializePermissions.js
   ```

   Each command prints the database name and asks you to type it (`hrms`).
   Check: the real run prints the permission count and the three roles
   `hr`, `manager` and `employee` (drill: 87 permissions; `hr` 80,
   `manager` 44, `employee` 30). A second dry run shows
   `0 would be created, 0 updated` and `+0 -0` for every role.
4. The first HR account. Use the HR person's real email; the password stays unknown to everyone:

   ```bash
   npm run prod -- src/scripts/createFirstHr.js <hr email> --name "First Last" --employee-id <ID> --joining-date YYYY-MM-DD --department HR --designation "HR Manager" --dry-run
   npm run prod -- src/scripts/createFirstHr.js <hr email> --name "First Last" --employee-id <ID> --joining-date YYYY-MM-DD --department HR --designation "HR Manager"
   ```

   The employee options are optional, but give them so HR can use
   attendance and leave too. The real run asks you to type the database
   name, so it needs a terminal (it refuses inside a script, by design).
   Check: "HR account created", "Employee profile ... created", "Written
   to the account audit". Running it again refuses: "An active HR account
   already exists", because this script only makes the first HR.
5. Remove the Admin's address from Atlas Network Access (A4).

**Not needed on a fresh install:** `npm run seed`, which creates demo
accounts and is refused on production in any case, `link:roles` and every
`migrate:*` script. Those exist for the old database.

## 8. First sign-in and set-up as HR (HR)

| # | Step | Check |
|---|---|---|
| H1 | The sign-in page, "Forgot password?", the HR email, then the 6-digit code from the email; choose a password. | HR signs in. The side menu shows Dashboard, Employees, Organisation, Attendance, Leave, Work, Performance, Updates and Access. |
| H2 | Organisation: create the **company** (name, entity type, working days), then fill its sections as needed. | The company is listed. |
| H3 | Organisation: create a **business unit** first, then the **departments** under it, the **designations** and the **locations**. A department can't be saved without a business unit, and an employee with a department needs its business unit too. | Each is listed under the company. |
| H4 | Attendance, Shifts: the company already has a default "General shift" (09:30 to 18:30), made the first time shifts are opened. Edit it or add shifts. | Shifts listed. |
| H5 | Leave, Leave types: the four standard types (EL earned, CL comp-off, SL sick (unpaid), LOP) appear the first time the page opens. Edit their rules. New codes can't be added. Set the **leave policy start date**: no earned leave is credited until it is set. Add the year's **holidays**: there are none until HR adds them. | The four types show your rules, the policy start date is set, and the holidays are listed. |
| H6 | Employees, Create employee: the **second HR person**, then managers, then employees (each with company, business unit, department, designation, location and manager). Each gets an invite link, valid 3 days, to set their own password. HR never sets a password. Give the second HR person the HR role in Access. | Each person signs in through their link. Two HR accounts means one can always restore the other's access. |
| H7 | Quick end-to-end check: an employee checks in; applies for leave; their manager approves; a manager assigns a task. | Attendance shows the day; the leave shows Approved; the employee sees the task. The bells show notifications. |
| H8 | Access, User access: "File storage", "Kept in the app's database", 0 KB of 250 MB. Upload a document (a task file is quickest) and open it. On Render, Manual Deploy, Restart service; open the file again. | The file is still there after the restart. |

**Leave balances start at zero.** Earned leave is credited monthly by
the daily leave-credit job (step 9), from the leave policy start date (H5). Until the first credit, the paid
part of a leave request is limited to the balance and the rest counts as
loss of pay. HR can add opening balances by hand in Leave.

**Payroll** components and statutory rules are created the first time
payroll is opened for a company. The sensitive permissions (`payroll.*`,
`salary.*`, `organization.company.approve`, `dsc.secret.read`,
`performance.review.finalise`) are given to nobody by default. Grant them
to named people with
`npm run prod -- src/scripts/grantPermission.js <email> <permission> --reason "why"`.

## 9. Daily jobs (nothing to set up; HR checks)

The API runs the three daily jobs itself, free: about 20 seconds after it
starts (on Render's free plan, the first visit after a sleep starts it),
then every hour while it is awake, each job once a day after it
succeeds; a failed one is tried again at the next hourly check. No Render
Cron Job is needed. Every job is safe to run again and catches up missed
days.

| Job | What it does |
|---|---|
| Leave credits | monthly earned leave and comp-off for days worked on a weekly off or holiday. **No earned leave is credited until HR sets the leave policy start date (H5)** |
| Missed check-outs | flags past days with a check-in and no check-out |
| Expiry reminders | reminders 30, 15 and 7 days before DSC, registration and document expiry |

HR (anyone with `notification.jobs.run`) sees them on **Profile, Jobs**:
for each job, where it stands today, the last run (automatic or by whom,
what it did, or why it failed), earlier runs, and a **Run now** button.
Leave credits show a plain warning while no leave policy start date is
set, because until then no earned leave is credited.

Check (HR, a minute after the first sign-in): Profile, Jobs says "The
daily jobs run by themselves", and each daily job shows "Done for today"
with its last run "automatically". After the 1st of the month the
employees' EL balances show 1 day. To stop the automatic runs, set
`JOBS_AUTORUN=off` on Render; the jobs then run only with Run now.

## 10. Backups (Admin)

Run a backup before any later script, and weekly. From `server/`, with
the new `.env.production.local` in place:
`npm run prod -- src/scripts/backupDatabase.js`. It is read-only and
writes to `C:\hrms-backups\hrms-<date-time>`. Uploaded files are in the
database, so the backup holds them too, and grows by their size
(mongodump does not compress). Store backups outside the repository.

---

## Plan limits that matter

The plans change, so check them on each provider's pricing page when you sign up. As of 2026-12:

| Service | Free plan | What it means here |
|---|---|---|
| **Atlas M0** | 512 MB of storage for everything (data, indexes and uploaded files), shared CPU, about 100 operations a second, 500 connections, limited data transfer per week. Backups on free clusters are limited, and older plans had none. | Fine for a small company to start. Uploads count against the same 512 MB, hence the budget below. Don't rely on Atlas backups on M0: run step 10. Move to a paid tier (Flex or M10) before the data nears the limit. A full M0 cluster stops accepting writes, and the whole app stops saving. |
| **Render free web service** | Sleeps after 15 minutes without requests; the next request waits about a minute while it wakes. 750 free hours a month per workspace. The disk is wiped at every sleep, deploy and restart. | The first person each morning waits about a minute. Files must be in the database (`FILE_STORAGE=database`), never on the disk. For a working day without waits, use a paid instance (Starter); paid instances never sleep. Pinging it to keep it awake still uses up the hours. |
| **Vercel Hobby** | Free, but only for personal, non-commercial use. | A company's HR system is commercial use, so Vercel's terms need the **Pro** plan. The site itself is light. A Render "Static Site" also works (root `client`, build `npm run build`, publish `dist`, a rewrite of `/*` to `/index.html`). |
| **Render cron jobs** | Not free; charged by run time. | Not needed: the API runs the daily jobs itself (step 9). |

### File storage budget

All uploaded files together may take at most `FILE_STORAGE_BUDGET_MB`
(default **250 MB**). HR sees the space used in Access, User access,
"File storage". From 70% a notice above every page tells HR. A file that
would go past the budget is refused with a plain message and nothing of
it is kept, so uploads can never fill the database and stop the rest of
the app.

- **On M0 (512 MB in all):** keep data plus budget well under 512 MB. A
  new company's data is a few MB in the first months (the drill's whole
  database, before uploads, was well under 1 MB), so 250 MB leaves room
  for both. Lower the budget as the data grows, or move to a paid tier
  and raise it.
- **Rough sizes:** profile photos are made smaller in the browser to 512
  px and come to 30 to 120 KB each, so 1,000 photos take about 60 MB.
  Document photos are made smaller to about 2000 px; a scanned PDF or
  document photo is typically 0.1 to 1 MB. Each file may be up to 5 MB.
  JPEG and PDF hardly compress, so count them at full size.
- **Changing it:** set `FILE_STORAGE_BUDGET_MB` on Render and redeploy. A
  value that isn't a positive number stops the API from starting, and the
  log says why.

### How to check the database's size on Atlas

- **The quick view:** Atlas, the project, Database (Clusters). The
  cluster card shows the storage used out of the plan's limit (for M0,
  out of 512 MB). This is the number that must stay under the limit.
- **Per collection:** the cluster, **Browse Collections**. The `hrms`
  database shows its storage size and index size, and each collection its
  own. Uploaded files are in `uploads.chunks` (the file contents) and
  `uploads.files` (one small record per file).
- **Over time:** the cluster, **Metrics**, the "Disk" or "Logical Size" charts.
- **Alerts:** Project, Alerts. Add an alert on storage (for example at 80%) to the owner's email.
- **From a terminal** (read-only), with `mongosh "<MONGO_URI>"`: `db.stats(1024*1024)` shows `dataSize`, `storageSize` and `indexSize` in MB, and `db.getCollection("uploads.chunks").stats(1024*1024).size` shows the files' size.
- **Inside the app:** Access, User access, "File storage" shows the files' total against the budget (not the rest of the data).

---

## What must NOT be copied across

| Do not copy | Why |
|---|---|
| `server/.env.production.local`, `server/.env.development.local`, any `.env` with values | They hold the old database address, password and keys. Make a new file with new values (step 7) |
| The old `JWT_SECRET` | Sessions signed with it would work on the new system |
| The old `EMPLOYEE_DATA_KEY`, `COMPANY_DATA_KEY`, `DSC_SECRET_KEY` | A new database gets new keys. The old ones are needed only if old data is moved (see the next section) |
| The old Atlas connection string, database user or password; old Render or Vercel environment settings | The new accounts are separate; nothing should reach the old cluster |
| The old SMTP password or email-service account | Make a new one for the company |
| Any database dump (`C:\hrms-backups\...`), `server/private_uploads/`, exported spreadsheets | Old data, including personal data. It stays out unless moving it is decided (next section) |
| `DEMO_PASSWORD`, the demo accounts (`hr@demo.com` and others), `npm run seed` | Development only. The seed is refused on production |
| Old invite links and password-reset codes | They belong to the old database and don't work on the new one |

The code itself, the repository history (clean, see step 2) and the docs carry over.

---

## If the existing data is copied into the new database instead

This isn't part of a fresh install. Doing it needs:

1. **The same keys, kept forever.** `EMPLOYEE_DATA_KEY` and
   `COMPANY_DATA_KEY` must be exactly the old values, because the
   encrypted fields (PAN, bank accounts, passport, voter ID, driving
   licence, company bank accounts, signatory PAN and Aadhaar) can only be
   read with them. `DSC_SECRET_KEY` must be the old value **if** any DSC
   secret was stored (on 2026-12-12 production had none, so a new one is
   fine until then). Run `src/scripts/checkDataKeys.js` against the copy
   first: every row must show 0 under "neither". Then the old keys must
   be kept as safely as new ones would be, because anyone who had the old
   files has them.
2. **`JWT_SECRET` can and should be new.** Nothing is encrypted with it; everyone signs in again once.
3. **A dump and restore.** A read-only `mongodump` of the old database
   (`backupDatabase.js`), then `mongorestore` of that folder into the new
   cluster's `hrms` database, by someone with
   write access to it. Restore before the first sign-in, into an empty
   database. Don't run `createFirstHr`; the old HR accounts come along.
   Then run `initializePermissions.js` (dry run first) so the roles match
   the code.
4. **Files.** Files already stored in the database (`uploads.files` and
   `uploads.chunks`, from `release-2` on) come with the dump. Files from
   before that were on Render's disk and are mostly gone. Count them with
   `src/scripts/countMissingFiles.js`. The records stay, and the app says
   "File missing, please upload again."
5. **Size.** Check the old database's size first (as above) against the
   new plan, files included.
6. **Accounts and email.** Users keep their passwords, and their emails
   must be real for "Forgot password?" to work
   (`list:placeholder-emails` lists the ones that aren't).
7. **The people who had the old keys** (the old `.env` files and
   backups) can read the copied data. Moving the data with the same keys
   doesn't end their access; only re-encrypting with new keys would, and
   no such script exists today.

---

## What the drill found (2026-12-12)

The drill ran on the Admin's laptop, on an empty local MongoDB database
(not Atlas). The API ran as on Render: `NODE_ENV=production`, variables
set directly, four newly generated keys held in memory only,
`FILE_STORAGE=database`. Sessions were signed with the drill's own new
`JWT_SECRET`; no password was set or used. The database was deleted
afterwards. The result was 35 of 35 checks passed on `main`, and 35 of 35
on `release-2` (including the file-storage check).

**What the empty database lacked, and which step created it:**

| Missing | Created by | Documents (drill) |
|---|---|---|
| Collections and indexes | the API at start-up, and the scripts | 7 to 66 collections, empty until used |
| Permissions and the three roles | `initializePermissions.js` | 87 permissions, 3 roles |
| Any account at all | `createFirstHr.js` | 1 user, 1 employee profile, 1 audit entry |
| A company | HR (H2) | 1 |
| A business unit | HR (H3). **A department can't be created without one**, and an employee with a department needs its business unit | 1 |
| Department, designation, location | HR (H3) | 1 each |
| A shift | the app, on first use: a default "General shift" 09:30 to 18:30 per company | 1, plus the drill's own |
| Leave types | the app, on first use: EL, CL, SL, LOP | 4 |
| Holidays | HR (H5); there are none until added | 0 |
| Leave balances | the daily leave-credit job, once HR sets the leave policy start date; the first leave request made 1 balance record | 0 credited |
| Payroll components, statutory rules | the app, the first time payroll is opened for a company | not opened in the drill |
| Notification preferences, bells | the app, as things happen | 5 notifications |
| File-storage collections | the first upload | `uploads.files` 1, `uploads.chunks` 1 |

**What only the seed creates today:** the three demo accounts
(`hr@demo.com`, `manager@demo.com`, `emp@demo.com`) with employees
EMP001 to EMP003 and their department and designation names, and a
random demo password. It also runs the permission set-up. The seed first
deletes users, employees, attendance, reports and leave. Nothing the
seed creates is needed: the two scripts above and HR's own set-up cover
it all, and the seed is refused on production.

**Other findings:**

- The first HR can't sign in until email works: the only way to set the
  first password is "Forgot password?", which needs SMTP, the database
  named `hrms` and `NODE_ENV=production`. That is why email (step 6)
  comes before step 7's HR sign-in.
- `createFirstHr.js` refuses placeholder emails, refuses if an HR account
  already exists, and its real run must be typed in a terminal.
- The API started cleanly on the empty database with all-new keys; there
  is nothing to prepare in Atlas beyond the user and network access.
