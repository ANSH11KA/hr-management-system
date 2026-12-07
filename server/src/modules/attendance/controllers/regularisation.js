import { wrap } from "../../../shared/utils/wrap.js";
import {
  cancelRegularisation,
  createManualEntry,
  createRegularisation,
  listMyRegularisations,
  listRegularisationsForReview,
  reviewRegularisation,
} from "../services/regularisationService.js";

// Own requests: attendance.regularise and an employee profile.
export const create = wrap(async (req, res) => {
  res.status(201).json(await createRegularisation(req.employee, req.body, req.user._id));
});

export const mine = wrap(async (req, res) => {
  res.json(await listMyRegularisations(req.employee, req.query));
});

export const cancel = wrap(async (req, res) => {
  res.json(await cancelRegularisation(req.employee, req.params.id));
});

// Review: attendance.regularisation.review.
export const list = wrap(async (req, res) => {
  res.json(await listRegularisationsForReview(req.user, req.employee, req.query));
});

export const review = wrap(async (req, res) => {
  res.json(await reviewRegularisation(req.params.id, req.body, req.user, req.employee));
});

// HR manual entry: attendance.manual_entry.
export const manualEntry = wrap(async (req, res) => {
  res.status(201).json(await createManualEntry(req.user, req.employee, req.body));
});
