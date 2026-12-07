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
