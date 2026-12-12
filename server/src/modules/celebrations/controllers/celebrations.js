// Celebrations and awards (routes/celebrations.routes.js). Identity comes
// from req.user / req.employee, never the body.
import { wrap } from "../../../shared/utils/wrap.js";
import { listCelebrations, setMyBirthdayVisibility } from "../services/celebrationService.js";
import { awardCandidates, awardHistory, currentAwards, employeeAwards, giveAward, manageAwards, updateAward, withdrawAward } from "../services/awardService.js";

export const celebrations = wrap(async (req, res) => {
  res.json(await listCelebrations({ query: req.query, employee: req.employee }));
});

export const myBirthday = wrap(async (req, res) => {
  res.json(await setMyBirthdayVisibility({ employee: req.employee, body: req.body }));
});

export const current = wrap(async (req, res) => {
  res.json(await currentAwards());
});

export const forEmployee = wrap(async (req, res) => {
  res.json(await employeeAwards({ employeeId: req.params.employeeId }));
});

export const manageList = wrap(async (req, res) => {
  res.json(await manageAwards({ query: req.query }));
});

export const candidates = wrap(async (req, res) => {
  res.json(await awardCandidates());
});

export const give = wrap(async (req, res) => {
  res.status(201).json(await giveAward({ body: req.body, user: req.user }));
});

export const update = wrap(async (req, res) => {
  res.json(await updateAward({ id: req.params.id, body: req.body, user: req.user }));
});

export const withdraw = wrap(async (req, res) => {
  res.json(await withdrawAward({ id: req.params.id, body: req.body, user: req.user }));
});

export const history = wrap(async (req, res) => {
  res.json(await awardHistory({ id: req.params.id }));
});
