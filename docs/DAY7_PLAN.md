# Day 7 plan: integration, testing, security, performance, documentation, deployment readiness

Scope: make the system ready to deploy. Nothing is deployed and production
is never touched during Day 7; the deployment itself follows the runbook
(I) later, run by a person.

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
3. new production keys
4. merge
5. every migration and init script from all days
6. second HR account
7. permission grants
8. cron jobs
9. SMTP
10. CORS and API base URL checks
11. post-deploy verification
12. rollback steps
