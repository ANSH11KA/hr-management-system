# Day 6 plan: Payroll, Policies, Announcements, Notifications

Same rules as Day 5: requirePermission on every route, own / team /
organisation scope, shared validators, upload factory, bell
notifications, history on every status change, nobody approves their
own work, no production, jobs built and tested but not scheduled.

Order: Part 1 (policies, announcements, notifications) first, then
Part 2 (payroll).

## Part 1

### A. Policies

Create, categories (Attendance, Leave, WFH, Code of Conduct, Handbook,
Holiday, Probation, Payroll, Exit, Other), document upload, versions,
effective date, draft -> published -> archived, audience (all, company,
department, location), employee acknowledgement per version with date,
who-hasn't-acknowledged report with CSV, history.

### B. Announcements

Company, HR, department, business unit, location; "important" flag;
publish and expiry dates; read / unread tracking per employee; history.

### C. Notifications

One service every module calls. In-app for all. Email as a second
channel behind a transport interface: a log-only transport in dev, SMTP
settings from env for production, never send real email from hrms_dev.
Per-user preferences per category.

Events: leave decisions, attendance issues, task assignment and
deadlines, help requests, DAR reminders, payroll processed, payslip
available, policy updates, important announcements.

Reminder jobs (DAR, task deadlines, unacknowledged policies): build and
test, don't schedule.

## Part 2

### D. Salary components

Configurable per company. Type (earning / deduction / employer
contribution), calculation (fixed, % of basic, % of gross, remainder),
taxable or not, counts for PF wage, counts for ESI wage.

Seed: Basic, HRA, Conveyance, Special Allowance, Other Allowances,
Bonus / Incentive, PF, ESI, Professional Tax, TDS, LOP deduction, Other
Deductions.

### E. Salary structures and assignment

Salary structures (templates) and employee salary assignment with
effective dates. A revision closes the old record and opens a new one;
full history. Annual CTC is the single source; show CTC, monthly gross
and estimated net. Salary data needs its own permissions and is never
shown in general employee lists.

### F. Statutory settings

All configurable with effective dates, nothing hard-coded in
calculation code: PF (rates, wage ceiling, employer split), ESI (rates,
wage limit), Professional Tax (per state slabs), LWF (per state), TDS.

Every rule set carries source, effective-from and a status "Not
verified" / "Verified by <user> on <date>". Seed commonly published
values as NOT VERIFIED.

TDS for this MVP: HR enters or imports the monthly amount per employee;
an optional estimate is clearly labelled as an estimate.

### G. Payroll run (per company per month)

select month -> fetch salary (effective that month) -> attendance and
LOP from the LOP feed -> approved leave -> earnings -> deductions -> net
-> HR review -> approval -> payslips -> processed.

- Statuses: Draft, Calculated, Under review, Approved, Locked.
- Proration by paid days; the basis is a company setting (calendar
  days, or a fixed 26 or 30). Joiners and leavers mid-month prorated.
- One-off lines per employee: adjustment, bonus / incentive,
  reimbursement, other deduction, each with a reason.
- Recalculate freely until approved. Approver must differ from the
  preparer. Approval is refused while any statutory rule used is "Not
  verified" (allowed on hrms_dev with a visible warning).
- A run stores a snapshot of every input and rule version it used.
- Locked month: attendance, regularisation, manual entry and leave
  changes for that month are refused or carried as an adjustment line
  into the next run; say which and why.
- Money in paise as integers; rounding rule is a setting; every
  payslip must reconcile exactly (earnings - deductions = net).
- Reports with CSV: payroll register, statutory summary (PF, ESI, PT),
  bank transfer list using the company's primary salary account.

### H. Payslips

PDF with company and employee details, employee ID, designation,
department, month, working / paid / leave / LOP days, earnings,
deductions, gross, net, payment date. Employee downloads their own
only; HR with permission downloads any; monthly history.

### I. Permissions

payroll.manage, payroll.approve, salary.read, salary.manage are held by
nobody by default and granted with grantPermission.js. payslip.own.read
is default for everyone.

## Tests

Worked examples with exact expected numbers for gross and net,
proration, LOP, mid-month joiner, PF and ESI ceilings, PT slabs,
rounding, approval and locking rules, payslip access, policy
acknowledgement, announcement targeting, notification delivery and
preferences. Extend smoke:dev for each part.

## Decisions (agreed before the build)

1. Libraries: pdfkit (payslip PDFs) and nodemailer (SMTP).
2. Older records stay readable: old policy categories stay as they are
   (new and edited policies use the new list), "Inactive" policies show
   as Archived, the old salary structures are read-only. Nothing is
   migrated automatically.
3. The salary assignment is the single source of CTC.
   Employee.annualCtc is kept in step with it; Employee.salary is
   retired. A script (dry run first, hrms_dev only for now) proposes an
   initial assignment per employee from annualCtc / salary / the old
   structure, for HR to review and confirm; nothing is created without
   confirmation.
4. Access after deploy: payroll.manage, payroll.approve, salary.read and
   salary.manage are held by nobody by default, so HR loses today's
   salary screens until granted. After deploying, run init:permissions
   on production (dry run first), then grant each person explicitly:

       npm run prod -- src/scripts/grantPermission.js <email> payroll.manage
       npm run prod -- src/scripts/grantPermission.js <email> payroll.approve
       npm run prod -- src/scripts/grantPermission.js <email> salary.read
       npm run prod -- src/scripts/grantPermission.js <email> salary.manage

   payroll.org.read is folded into salary.read.
5. Approving with "Not verified" statutory rules is allowed only when
   PAYROLL_ALLOW_UNVERIFIED_RULES is set (only in .env.development.local),
   with a visible warning; it is ignored when NODE_ENV=production.
6. Locked month: corrections are not refused. Regularisation, HR manual
   entry and leave changes dated in a locked month still go through
   their normal approval. The locked run and its payslips never change;
   the pay difference (arrears or recovery) goes into the next run as an
   adjustment line naming the date and reason, and HR sees a list of
   pending carry-overs. Anything that would bypass approval is refused.
7. PT and LWF use the state of the employee's work location. With no
   state there, the employee is flagged in the run instead of guessed.
8. Email can be switched off per category, except payslip-available,
   which is always on and contains no amounts and no attachment, only a
   link to sign in.

Also:
- Payslip PDFs are generated on demand from the run's snapshot, not
  stored as files.
- Salary amounts are masked in logs and never written to the audit log
  in clear: the log records "changed", who and when.
- One payroll run per company per month: starting another is refused.