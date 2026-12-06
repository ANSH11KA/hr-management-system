import { wrap } from "../../../shared/utils/wrap.js";
import { createDraft, deleteDraft, getDraft, listDrafts, saveDraft } from "../services/employeeDraftService.js";

// Create employee drafts (HR with employee.create).
export const list = wrap(async (req, res) => res.json(await listDrafts()));
export const get = wrap(async (req, res) => res.json(await getDraft(req.params.id)));
export const create = wrap(async (req, res) => res.status(201).json(await createDraft(req.body, req.user._id)));
export const save = wrap(async (req, res) => res.json(await saveDraft(req.params.id, req.body, req.user._id)));
export const remove = wrap(async (req, res) => res.json(await deleteDraft(req.params.id)));
