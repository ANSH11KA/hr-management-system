# Home dashboard

The new Home dashboard for HR, managers and (part D) employees. Branch `home-dashboard` (from
`ui-redesign`), worktree `..\hrms-home`. Plan approved 2026-12-09.

## Decisions

- One selected day drives the page (default today). Clicking a calendar day or a bar in "Present each day" selects it.
- "In office" is hidden until biometric punches exist. "Present each day" is a single-colour bar; the API already returns `office` and `remote` (null for now) so the split can be added without a redesign.
- Important task: priority High or Urgent, not completed, due that day. Overdue important tasks are counted in the card's hover detail.
- Managers get the same dashboard for their team (direct and indirect reports). Employees get their own version (part D): own day, own attendance month, own important tasks, holidays and announcements; no organisation or team numbers.
- Today's quick actions and work cards stay below the new layout. Pending approvals and My day keep their existing actions and API calls.
- Charts are plain SVG and CSS: no chart library, no new dependency.

## API

`server/src/modules/dashboard/services/overview.js` (loaders) and `overviewRules.js` (pure, tested in `test/homeDashboard.test.js`).

| Route | Guard | Returns |
|---|---|---|
| `GET /dashboard/overview?date=YYYY-MM-DD` | `dashboard.read`; scope from `attendance.org.read` (organisation) or `attendance.team.read` (team); anyone else 403 | the day's kind (working, weekly off, holiday), counts (expected, present, on time, late, on leave, not checked in), important tasks (due, overdue), present by department, present on the last 7 working days, average hours on the last 6 working days |
| `GET /dashboard/calendar?month=YYYY-MM[&company=ID]` | same | holidays (HR may pick a company; otherwise the user's), announcements (scheduled ones only for `announcement.manage`), important tasks by due date, present per past day |
| `GET /dashboard/me?month=YYYY-MM` | `dashboard.read`, an employee profile, and `attendance.own.read` (checked in the service); else 403 | the employee's own month (`services/myHome.js`): every day's kind, holiday name, own status, check-in/out, worked minutes and approved leave; the month's counts (the same function as the Attendance page, `myHistoryService`); the holidays that apply to them; announcements published to them; own important tasks due this month and the overdue count (null without a task read code). Every query is filtered by the employee's own id; no counts across people, no other names (`test/myHome.test.js`) |

- A future day: attendance counts are null; on leave shows approved leave so far.
- A weekly off or holiday: attendance counts are null, with the day's kind and holiday name.
- Tasks follow the task read codes (organisation for `task_assignment.org.read`, else the scope's people); none without a task read code.
- Speed: the scope's employees are loaded once; one query for the day's records, one aggregate grouped by date for both series, one for leave, one for tasks, all in parallel. The organisation view is cached for 60 seconds per date.
- New indexes: `TaskAssignment { isActive, priority, dueDate }`, `Announcement { status, publishAt }`.

## Row 3 notes

- Calendar: Monday first; months can be paged; the selected day's month stays loaded. Holidays are the user's company (HR without a profile: every company); the HR company picker is not built.
- My day and Pending approvals make no request of their own: they use GET /dashboard and GET /dashboard/work, which the page already loads (WorkDashboard hands its data up through `onData`), and link to the same pages as the cards below.
- Pending approvals: HR, leave requests waiting for HR; managers, team leave requests, report tasks to review, overdue reviews, open blockers; anyone, performance reviews waiting for their evaluation and help requests waiting for their answer.

## Stage 3 (later, not now)

- Move the live working-hours and lunch timers into the new My day card. Until then employees keep the old "My Dashboard" row below the new layout.
- Number cards on phones: tap to open a card's detail (the hover/focus box is off at 720px or narrower).
- HR choosing another company's holidays on the calendar (the API already takes `&company=ID`).

## Parts

| Part | What | Status |
|---|---|---|
| A | Endpoints, scope, indexes, tests | done |
| B | Row 1 number cards, row 2 charts (donut, present each day, departments) | done (015d9ca) |
| C | Row 3: month calendar, day list and hours line chart, My day and Pending approvals; the selected day | done; browser-checked as HR in part E |
| E | Speed check on local hrms_perf, smoke checks, browser check | done (0c39853, d827acb; results below) |
| D | The employee version (last) | done (results below) |

## Part E results (2026-12-10)

- Speed (local hrms_perf, 2,000 employees): organisation overview 92 ms uncached, 13 ms cached; team of 210, 76 ms; calendar 59 ms (organisation), 71 ms (team). Every main query uses an index. See 0c39853.
- Server tests 1288/1288; client build passes.
- smoke:dev on hrms_dev (API from this worktree on :5004): 330 passed, 1 failed. All 7 Home dashboard checks pass. The failure is "Roles: copy the Employee role": hrms_dev's Employee role holds `work_breakdown.write`, which only the `work-breakdown` branch defines, so this branch refuses it as unknown. Shared-database drift between branches, not this branch's code; it goes away once `work-breakdown` is merged in.
- Browser check as HR (headless Edge, session signed with the dev JWT_SECRET like smoke's fallback; no password used or stored): at 1366 px all of rows 1-3 render with data, no console errors, no failed API calls, "opus feble-coding" absent; clicking a calendar day selects it and reloads the cards and charts; no horizontal scroll at 390 px.
- Found, not changed (decisions for the user):
  - At 390 px the four number cards stay in one row (`.number-cards`, the shared "one row, never wraps" rule), so their labels are cut ("Pres…", "On le…", "Impo…").
  - The page's old `CalendarPanel` (Sunday first, Holiday/Meeting/Announcement) still renders below the new layout for HR and managers, so there are two calendars.
- Manager view: covered by the smoke checks only; not browser-checked (done afterwards, see below).

## After part E (2026-12-10)

- Number cards at 720px or narrower (c309768): still one row; the row scrolls sideways and each card is at least 130px and as wide as its label and value, so nothing is cut. The hover/focus detail box is off at that width (the scrolling row would clip it; touch has no hover). No change above 720px. Checked on the Home dashboard, Employees and Leaves (and Attendance for an employee).
- One calendar (d238110): the old `CalendarPanel` is gone for HR and managers who get the new layout, and for employees who get part D. Its "Meeting" type was only a label: no branch has meeting data (no model, route or field; GET /dashboard never sends `meetings`). It still shows only for a user with neither version (no `attendance.*.read`).
- Manager browser check: mgr.212wh@demo.com (a smoke-run manager; the demo mgr@demo.com has no active reports on hrms_dev). Team of 3, all direct, all Engineering. The overview the page loaded (level team, 3 expected, "Engineering 0 of 3") matches an independent walk of `Employee.manager` in hrms_dev exactly; the organisation has 582 active employees.

## Part D results (2026-12-10)

- Page: `components/home/EmployeeHome.jsx` for users with `dashboard.read` and `attendance.own.read` and neither `attendance.team.read` nor `attendance.org.read`. Row 1: My status, Checked in, Hours worked, Important tasks (own, due that day; overdue in the detail). Row 2: the month calendar with the employee's own status as the small text (H/A/T tags as for HR), On this day, My attendance this month (the Attendance page's counts), My day. One request per month (GET /dashboard/me); the old summary, quick actions and work cards stay below.
- Role test (`test/myHome.test.js`, models stubbed, every filter recorded): an employee's month loads only their own attendance, leave, chosen holidays and tasks (`employee` / `assignedTo` is their id), no employee list and no aggregate across people; the response carries no counts, departments, present-per-day or assignee and never another employee's id; the organisation and team endpoints stay 403; without `attendance.own.read` or without a profile, 403 and nothing loaded.
- Browser check as an employee (emp@demo.com, signed session, no password): the page calls only GET /dashboard and GET /dashboard/me (never the overview or calendar), shows no organisation or team cards, no console errors, no failed API calls; at 390px the card rows scroll with no cut labels.
- Decided 2026-12-10: keep it for now (see Stage 3). The old employee summary row ("My Dashboard": Attendance, Working hours, Lunch, Today's DAR, Latest leave) still sits below the new layout, so today's status shows twice. Its live timers for working hours and lunch aren't in the new cards.
