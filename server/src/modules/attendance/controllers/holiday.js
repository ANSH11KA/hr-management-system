import { wrap } from "../../../shared/utils/wrap.js";
import {
  chooseOptionalHoliday,
  createHoliday,
  deleteHoliday,
  listHolidays,
  updateHoliday,
  withdrawOptionalHoliday,
} from "../services/holidayService.js";

// GET /holidays: everyone (scope depends on holiday.manage).
export const list = wrap(async (req, res) => {
  res.json(await listHolidays({ user: req.user, employee: req.employee, query: req.query }));
});

// POST /holidays, PUT /holidays/:id, DELETE /holidays/:id: holiday.manage.
// POST: companyIds[] creates one per company (some may be skipped); a
// single company (older clients) works as before.
export const create = wrap(async (req, res) => {
  const { status, body } = await createHoliday(req.body, req.user._id);
  res.status(status).json(body);
});

// ?scope=one (default) | group
export const update = wrap(async (req, res) => {
  res.json(await updateHoliday(req.params.id, req.body, req.user._id, req.query.scope));
});

export const remove = wrap(async (req, res) => {
  res.json(await deleteHoliday(req.params.id, req.query.scope));
});

// POST / DELETE /holidays/:id/choose: the employee's own optional holidays.
export const choose = wrap(async (req, res) => {
  res.status(201).json(await chooseOptionalHoliday(req.params.id, req.employee, req.user._id));
});

export const withdraw = wrap(async (req, res) => {
  res.json(await withdrawOptionalHoliday(req.params.id, req.employee, req.user._id));
});
