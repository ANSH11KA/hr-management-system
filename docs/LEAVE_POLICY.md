Attendance day rules
- < 4h worked = Absent; 4h to < 8h = Half day; >= 8h = Full day.
- "Full-day approval": if a day is Half day, the employee can request
  Full day with a reason; only HR approves; approved -> Full day,
  audited. (Reuse the regularisation request flow as a new type.)
- Late: check-in after 9:45 -> late mark + HR notification (existing).
  No deduction for lates.

Leave types (make them configurable: LeaveType model with code, name,
paid, accrual, carryForward, allowNegative, etc.; seed these):
- EL Earned: paid; +1 on the 1st of every month (12/year); employees
  joining on/before the 15th get that month's EL on joining, else from
  next month; probation included; unlimited carry forward; can take
  the whole balance at once.
- CL Comp-off: paid; earned only by working on a weekly off/holiday
  (worked_on_off_day): Half-day worth = 0.5, Full-day worth = 1;
  credited when the day is finalised; never expires.
- SL Sick: unpaid (always LOP).
- LOP Unpaid: unpaid.
- Requested paid days beyond the balance become LOP days.
- No sandwich rule: weekly offs and holidays inside a leave range are
  not counted (use the work calendar).

Balances
- Per employee per leave type, from the existing append-only
  LeaveTransaction ledger (credits, debits, reversals, adjustments).
- Monthly EL credit job (idempotent per employee+month) and CL credit
  on worked_on_off_day; build + test, schedule like the other jobs
  (tell me the cron settings), don't schedule now.
- Opening balances: HR picks a policy start date; a backfill credits
  1 EL per month from max(start date, joining date); preview first,
  then apply; HR can adjust with a reason (audited).
- Re-evaluate already approved leaves that were recorded as unpaid
  because no balance existed: HR screen with preview of changes,
  apply on confirm, audited.
- Balance API + UI: employee sees own balances and ledger; manager
  sees team; HR sees all and can adjust.
- LOP feed: per employee per month, LOP days from unpaid leave and
  Absent days, as an API for payroll later.

Also: let employees cancel an approved leave that hasn't started
(reverses the ledger); notifications to applicant and approver.
