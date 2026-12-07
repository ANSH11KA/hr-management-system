// Optional holidays (Holiday.type "Optional"). Pure: no database access.
//
// An employee chooses up to their company's Company.optionalHolidaysPerYear
// optional holidays per calendar year, from those that apply to them
// (company, location / state). A chosen one is a day off in their work
// calendar. They choose it on or before the day, and only when nothing
// else is booked that day (leave, or a check-in on the day itself); they
// may withdraw it until the day before.

import { OPTIONAL_HOLIDAY_TYPE } from "../models/Holiday.js";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// Quota when the company has none set.
export const DEFAULT_OPTIONAL_HOLIDAYS_PER_YEAR = 2;

export const quotaOf = (company) => {
  const value = Number(company?.optionalHolidaysPerYear);
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_OPTIONAL_HOLIDAYS_PER_YEAR;
};

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Throws when the employee can't choose `holiday`. Pure.
//   applies:   holidayApplies(holiday, employee scope, includeOptional)
//   used:      their current choices in the holiday's year
//   alreadyChosen, hasLeave (approved or pending leave that day),
//   checkedIn (an attendance record that day)
export const assertCanChoose = ({ holiday, today, quota, used, applies, alreadyChosen = false, hasLeave = false, checkedIn = false }) => {
  if (!holiday || holiday.isActive === false) throw httpError(404, "Holiday not found.");
  if (holiday.type !== OPTIONAL_HOLIDAY_TYPE) throw httpError(400, "This holiday isn't optional; it applies without choosing.");
  if (!applies) throw httpError(403, "This holiday isn't offered to you.");
  if (holiday.date < today) throw httpError(400, "This day has passed.");
  if (alreadyChosen) throw httpError(409, "You have already chosen this holiday.");
  if (quota === 0) throw httpError(409, "Your company doesn't offer optional holidays.");
  if (used >= quota) {
    throw httpError(409, `You have already chosen ${plural(quota, "optional holiday")} for ${holiday.date.slice(0, 4)}, the most allowed. Withdraw one to choose this.`);
  }
  if (hasLeave) throw httpError(409, "You have leave on this day. Cancel or change the leave first.");
  if (checkedIn) throw httpError(409, "You have already checked in on this day.");
};

// Throws when a choice can't be withdrawn. Pure.
export const assertCanWithdraw = ({ choice, today }) => {
  if (!choice) throw httpError(404, "You haven't chosen this holiday.");
  if (choice.date <= today) throw httpError(409, "A chosen holiday can only be withdrawn before the day.");
};
