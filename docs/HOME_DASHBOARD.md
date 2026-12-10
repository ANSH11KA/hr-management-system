# Home dashboard

The new Home dashboard for HR and managers. Branch `home-dashboard` (from
`ui-redesign`), worktree `..\hrms-home`. Plan approved 2026-12-09.

## Decisions

- One selected day drives the page (default today). Clicking a calendar day or a bar in "Present each day" selects it.
- "In office" is hidden until biometric punches exist. "Present each day" is a single-colour bar; the API already returns `office` and `remote` (null for now) so the split can be added without a redesign.
- Important task: priority High or Urgent, not completed, due that day. Overdue important tasks are counted in the card's hover detail.
- Managers get the same dashboard for their team (direct and indirect reports). Employees keep today's dashboard until part D (a personal version, no organisation numbers).
- Today's quick actions and work cards stay below the new layout. Pending approvals and My day keep their existing actions and API calls.
- Charts are plain SVG and CSS: no chart library, no new dependency.

## API

`server/src/modules/dashboard/services/overview.js` (loaders) and `overviewRules.js` (pure, tested in `test/homeDashboard.test.js`).

| Route | Guard | Returns |
|---|---|---|
| `GET /dashboard/overview?date=YYYY-MM-DD` | `dashboard.read`; scope from `attendance.org.read` (organisation) or `attendance.team.read` (team); anyone else 403 | the day's kind (working, weekly off, holiday), counts (expected, present, on time, late, on leave, not checked in), important tasks (due, overdue), present by department, present on the last 7 working days, average hours on the last 6 working days |
| `GET /dashboard/calendar?month=YYYY-MM[&company=ID]` | same | holidays (HR may pick a company; otherwise the user's), announcements (scheduled ones only for `announcement.manage`), important tasks by due date, present per past day |

- A future day: attendance counts are null; on leave shows approved leave so far.
- A weekly off or holiday: attendance counts are null, with the day's kind and holiday name.
- Tasks follow the task read codes (organisation for `task_assignment.org.read`, else the scope's people); none without a task read code.
- Speed: the scope's employees are loaded once; one query for the day's records, one aggregate grouped by date for both series, one for leave, one for tasks, all in parallel. The organisation view is cached for 60 seconds per date.
- New indexes: `TaskAssignment { isActive, priority, dueDate }`, `Announcement { status, publishAt }`.

## Row 3 notes

- Calendar: Monday first; months can be paged; the selected day's month stays loaded. Holidays are the user's company (HR without a profile: every company); the HR company picker is not built.
- My day and Pending approvals make no request of their own: they use GET /dashboard and GET /dashboard/work, which the page already loads (WorkDashboard hands its data up through `onData`), and link to the same pages as the cards below.
- Later, not now: HR choosing another company's holidays on the calendar (the API already takes `&company=ID`).
- Pending approvals: HR, leave requests waiting for HR; managers, team leave requests, report tasks to review, overdue reviews, open blockers; anyone, performance reviews waiting for their evaluation and help requests waiting for their answer.

## Parts

| Part | What | Status |
|---|---|---|
| A | Endpoints, scope, indexes, tests | done |
| B | Row 1 number cards, row 2 charts (donut, present each day, departments) | done (015d9ca) |
| C | Row 3: month calendar, day list and hours line chart, My day and Pending approvals; the selected day | done; browser-checked as HR in part E |
| E | Speed check on local hrms_perf, smoke checks, browser check | done (0c39853, d827acb; results below) |
| D | The employee version (last) | |

## Part E results (2026-12-10)

- Speed (local hrms_perf, 2,000 employees): organisation overview 92 ms uncached, 13 ms cached; team of 210, 76 ms; calendar 59 ms (organisation), 71 ms (team). Every main query uses an index. See 0c39853.
- Server tests 1288/1288; client build passes.
- smoke:dev on hrms_dev (API from this worktree on :5004): 330 passed, 1 failed. All 7 Home dashboard checks pass. The failure is "Roles: copy the Employee role": hrms_dev's Employee role holds `work_breakdown.write`, which only the `work-breakdown` branch defines, so this branch refuses it as unknown. Shared-database drift between branches, not this branch's code; it goes away once `work-breakdown` is merged in.
- Browser check as HR (headless Edge, session signed with the dev JWT_SECRET like smoke's fallback; no password used or stored): at 1366 px all of rows 1-3 render with data, no console errors, no failed API calls, "opus feble-coding" absent; clicking a calendar day selects it and reloads the cards and charts; no horizontal scroll at 390 px.
- Found, not changed (decisions for the user):
  - At 390 px the four number cards stay in one row (`.number-cards`, the shared "one row, never wraps" rule), so their labels are cut ("Pres…", "On le…", "Impo…").
  - The page's old `CalendarPanel` (Sunday first, Holiday/Meeting/Announcement) still renders below the new layout for HR and managers, so there are two calendars.
- Manager view: covered by the smoke checks only; not browser-checked.
