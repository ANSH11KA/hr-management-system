# Work breakdown

Breakdown entries under a task or under a line of a daily report (DAR):
what was done, when, for how long, who added it, whether anyone helped,
and remarks by the employee and the manager. Entries nest.

Plan approved 2026-12-09; D1-D6 accepted the same day. Branch `work-breakdown` (from `ui-redesign`),
worktree `..\hrms-work`.

## Decisions

| # | Question | Decision |
|---|---|---|
| D1 | The one-level steps embedded in a task (`TaskAssignment.breakdown`, branch `tasks-breakdown`) | Replaced by this feature in the screens. The embedded field stays in the model. Existing steps show read-only under the task as "Earlier steps" (decided 2026-12-09), so nothing typed disappears. |
| D2 | Do a task's entries show under the DAR line linked to that task? | Yes, read-only, those dated on the report's date, marked "from the task". Stored once. |
| D3 | Who adds entries | The owner (the task's assignee or the report's employee) and, on a task, its helpers. Everyone changes and deletes only their own entries. |
| D4 | When a DAR's entries lock | Entries follow the report's own editable state: editable in Draft and Revision Required, read-only otherwise. A revision request makes them editable again (tested). |
| D5 | Overlapping times at the same level | Allowed; the screen warns. |
| D6 | Deleting an entry that has sub-entries | Blocked unless "delete with its sub-entries" is confirmed; then the branch goes. |

## Data

One `WorkEntry` document per entry (`server/src/modules/work-breakdown/models/WorkEntry.js`):

- parent: `parentType` (`task` | `dar_line`), `task`, or `report` + `line`
- `owner`: the employee the task or report belongs to (scope checks)
- nesting: `parentEntry`, `depth`, `ancestors` (every entry above, top first)
- `text`, `date`, `startTime`, `endTime`, `minutes` (from start and end)
- `helped`, `helpers` (employees), optional `helpRequest` (one of the task's)
- `employeeRemark`; `managerRemark`, `managerRemarkBy`, `managerRemarkAt`
- `createdBy`, `createdByEmployee`, `createdAt`, `updatedBy`, `updatedAt`
- soft delete: `deletedAt`, `deletedBy`

## Rules

`server/src/modules/work-breakdown/services/workEntryRules.js` (pure, tested in `test/workEntryRules.test.js`).

- Read: the parent's read scope (task: `task_assignment.read` / `team.read` / `org.read`; DAR: `dar.own.read` / `team.read` / `org.read`), plus a task's helpers. Anyone else gets 404.
- Add: `work_breakdown.write`, and the owner or a helper on the task. Edit and delete: only one's own entries.
- Manager remark: `work_breakdown.remark`, in review scope, never on one's own entry; allowed when locked.
- Locked: a task while Completed (reopening unlocks); a report from Submitted on.
- Limits: 5 levels; 50 entries under one row; 500 per task or report line; text 500 characters; remarks 1,000; 10 helpers.
- Times: HH:mm, end after start on the same day; a done entry not in the future (IST); a DAR entry is on the report's date; an entry with times lies within its parent's time when the parent has times too.
- Totals: each row shows its entries (direct and all levels), how many are done, the done time and the planned time. An entry inside another with times and the same status splits up that one's time and isn't counted again; planned time never counts as done.

## Plans (decided 2026-12-11)

On a task, a breakdown is a plan as well as a record: the employee lays out what to do first, second and third (breakdowns under breakdowns) and ticks them off. Rules in `workEntryRules.js`, tests in `test/workEntryPlans.test.js` (pure) and `test/workEntries.test.js` (API).

1. Status `todo` (To do) or `done` (Done), shown as a tick box. Breakdowns made before this are Done (`npm run migrate:breakdown-status`). A POST without a status is Done, as before.
2. To do: any date, also in the future; start and end optional (both or neither). A date after the task's due date saves with a warning.
3. Done: start and end required; date and end time not in the future. Ticking a plan without times (or dated in the future) asks for the date and times first. Unticking sets it back to To do. `doneAt` / `doneBy`: who ticked it and when.
4. Under another: inside the parent's time only when both have times. Giving a parent times later: its timed children must fit.
5. Order among siblings: by date; on a date, those with times by start time, then those without in a manual order (`position`), moved with Move up / Move down (`PATCH /work-entries/:id/move`, one's own only).
6. Task totals: "3 of 5 done · 2h 30m done · 4h planned". A daily report line keeps "N breakdowns · time".
7. Daily reports: under a line linked to a task, only the task's done breakdowns of the report date. A line's own breakdowns are always done, on the report date.
8. Who: unchanged. Ticking is a change, so only on breakdowns one added (owner or helper); the manager and HR read and remark.
9. Completing a task lists its breakdowns still To do in the confirmation; it doesn't block.

Also:
- A breakdown can be ticked Done while breakdowns under it are still To do; its row then shows the tick and a badge such as "0 of 1 done" for the ones under it.
- A To do dated in the past looks like any other To do ("To do · date · no time set"); it isn't marked late.
- Breakdown minutes are counted only on the task card, the breakdown header and the daily report line. The home dashboard and the reports don't read them.
- Keyboard: the tick box (Space), the To do / Done choice (arrow keys) and Move up / Move down (Enter) work without a mouse.

## API

Routes in `server/src/routes/workBreakdown.routes.js`, handlers in `work-breakdown/controllers/workEntries.js`.

| Route | Guard | What |
|---|---|---|
| `GET /work-entries?task=ID` or `?report=ID&line=ID` | a task or DAR read permission, then the parent's scope | the entries, totals, what the user may do, and (DAR line linked to a task) the task's entries on the report date |
| `GET /work-entries/summary?tasks=ID,ID` or `?report=ID` | same | counts and time per task or per report line (tasks the user can't see are left out) |
| `POST /work-entries` | `work_breakdown.write` | add (body: `task` or `report` + `line`, optional `parentEntry`, fields); answers overlap warnings |
| `PATCH /work-entries/:id` | `work_breakdown.write` | change one's own entry, also tick it Done or back to To do (`status`); a new time must still hold its sub-entries; answers overlap and due-date warnings |
| `PATCH /work-entries/:id/move` | `work_breakdown.write` | `{ direction: "up" \| "down" }`: one's own breakdown without a time, among its siblings without a time on that date |
| `DELETE /work-entries/:id?withChildren=1` | `work_breakdown.write` | soft delete; with sub-entries only when confirmed, and only if every entry in the branch is one's own |
| `PATCH /work-entries/:id/manager-remark` | `work_breakdown.remark` | the manager remark, with who and when |

Anything outside the user's scope answers 404.

## Permissions

| Code | Meaning | HR | Manager | Employee |
|---|---|---|---|---|
| `work_breakdown.write` | Add, change and delete own entries | yes | yes | yes |
| `work_breakdown.remark` | Manager remark on entries in scope | yes | yes | no |

Default role sizes after this: hr 78, manager 43, employee 30.

`npm run init:permissions` is needed on hrms_dev before trying it, and on production at deploy (dry run first).

## Old one-level steps (D1)

- hrms_dev, checked 2026-12-09 through the API as HR: 141 tasks, none with steps.
- Production backup of 2026-12-08 17:00 IST, read offline: 5 tasks, 2 with steps, 5 steps, 1 with a manager remark.
- Production: steps could only have been saved between PR #1 (2026-11-28 22:36 IST, the feature) and PR #3 (2026-12-04 16:49 IST, the bug that stopped saving), and only if production ran main then. 
- If the save hotfix goes live, new steps will be stored on production until this feature deploys.
- Decided: shown read-only under the task as "Earlier steps"; converting them to entries can follow later if wanted.

## Screens

Client: `client/src/components/workBreakdown/` (WorkBreakdownTree, WorkEntryRow, WorkEntryForm, EarlierSteps, workBreakdownUtils).

- Screen wording: the screens call each work entry a "breakdown" ("Add breakdown", "2 breakdowns · 1h 30m", the form field "Task breakdown" with the placeholder "Which part of the task did you do?"). The API's messages say "breakdown" too; the code, API paths (/work-entries) and database (workentries) still say "entry".
- Tasks page: the arrow on a task card opens its work breakdown. The card's badge shows "N breakdowns · time" (or the number of earlier steps). "Add breakdown" appears for those who may add; each breakdown's arrow shows when, who added and changed it, help, both remarks, the actions allowed (Add breakdown under it, Edit, Delete, manager remark) and the breakdowns under it.
- Daily report page (/reports): under each line of a saved report, a "Work breakdown" row with an arrow and the line's entries and time. Opened, it shows the line's tree and, for a line linked to a task, that task's entries on the report date (read-only, "From the task"). The owner adds while the report is Draft or Revision Required; managers and HR in scope add manager remarks on each entry, next to the report's review panel.
- The old "Work breakdown" window (TaskBreakdownModal) is no longer opened; its files stay until the old steps are retired.

## Deploy

1. `init:permissions`, dry run first (hr 78, manager 43, employee 30).
2. `migrateTaskStepsToWorkEntries.js --dry-run`, then for real: each old one-level task step becomes a top-level entry under its task (title -> what was done; description, status, blocker and old remark -> employee remark; manager remark and its time kept; the full original step kept in `legacyStep`). Converted steps no longer show under "Earlier steps"; skipped ones (no valid date or times, no user account) stay there. Safe to run again. Rules: `services/legacySteps.js`, tests: `test/legacySteps.test.js`.
3. `migrateWorkEntryStatus.js --dry-run`, then for real: every breakdown without a status becomes Done (doneAt = last change, doneBy = who added it), position 0. Safe to run again. (Converted steps from step 2 are created with status Done.)

## Parts

| Part | What | Status |
|---|---|---|
| A | Model, rules, unit tests | done |
| B | API, permissions, handler and role tests | done |
| C | Tasks page tree | done |
| D | DAR page tree and manager review | done |
| E | Smoke section, browser check on :5175 | needs OK (writes to hrms_dev) |
