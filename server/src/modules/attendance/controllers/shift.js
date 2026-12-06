import { wrap } from "../../../shared/utils/wrap.js";
import {
  createShift,
  deleteShift,
  getAssignments,
  listShifts,
  searchCandidates,
  setAssignments,
  updateShift,
} from "../services/shiftService.js";

// All routes need shift.manage.
export const list = wrap(async (req, res) => {
  res.json(await listShifts(req.query.company, req.user._id));
});

export const create = wrap(async (req, res) => {
  res.status(201).json(await createShift(req.body, req.user._id));
});

export const update = wrap(async (req, res) => {
  res.json(await updateShift(req.params.id, req.body, req.user._id));
});

export const remove = wrap(async (req, res) => {
  res.json(await deleteShift(req.params.id));
});

export const assignments = wrap(async (req, res) => {
  res.json(await getAssignments(req.params.id));
});

export const candidates = wrap(async (req, res) => {
  res.json(await searchCandidates(req.params.id, req.query.search));
});

export const assign = wrap(async (req, res) => {
  res.json(await setAssignments(req.params.id, req.body));
});
