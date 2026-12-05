import { wrap } from "../../../shared/utils/wrap.js";
import { createHoliday, deleteHoliday, listHolidays, updateHoliday } from "../services/holidayService.js";

// GET /holidays: everyone (scope depends on holiday.manage).
export const list = wrap(async (req, res) => {
  res.json(await listHolidays({ user: req.user, employee: req.employee, query: req.query }));
});

// POST /holidays, PUT /holidays/:id, DELETE /holidays/:id: holiday.manage.
export const create = wrap(async (req, res) => {
  res.status(201).json(await createHoliday(req.body, req.user._id));
});

export const update = wrap(async (req, res) => {
  res.json(await updateHoliday(req.params.id, req.body, req.user._id));
});

export const remove = wrap(async (req, res) => {
  res.json(await deleteHoliday(req.params.id));
});
