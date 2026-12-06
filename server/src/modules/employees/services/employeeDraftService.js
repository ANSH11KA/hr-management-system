// Autosaved Create employee drafts (models/EmployeeDraft.js).
import mongoose from "mongoose";

import EmployeeDraft from "../models/EmployeeDraft.js";
import { decrypt, encrypt } from "../utils/employeeEncryption.js";

const httpError = (status, message) => Object.assign(new Error(message), { statusCode: status });

export const MAX_DRAFT_BYTES = 64 * 1024;
const SECTION_STATUSES = new Set(["done", "attention", "not_started"]);

// Keys never stored in a draft, wherever they appear.
const FORBIDDEN_KEYS = new Set(["password", "confirmPassword", "aadhaarNumber", "aadhaarFull", "confirmAccountNumber"]);

// A JSON-safe copy of the form without forbidden keys. In every string
// except an account number, a 12-digit run (a possible Aadhaar number,
// spaced or not) is blanked. Pure.
const AADHAAR_LIKE = /(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g;

export const sanitizeDraftData = (data) => {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw httpError(400, "Draft data must be an object.");
  const clean = (value, key = "", depth = 0) => {
    if (depth > 8) return undefined;
    if (Array.isArray(value)) return value.slice(0, 50).map((item) => clean(item, key, depth + 1));
    if (value && typeof value === "object") {
      const out = {};
      for (const [name, item] of Object.entries(value)) {
        if (FORBIDDEN_KEYS.has(name) || name.startsWith("$")) continue;
        const next = clean(item, name, depth + 1);
        if (next !== undefined) out[name] = next;
      }
      return out;
    }
    if (typeof value === "string") {
      if (key === "accountNumber") return value.replace(/\D/g, "").slice(0, 18);
      // The UAN is also 12 digits; it isn't an Aadhaar number.
      if (key === "uan") return value.replace(/\D/g, "").slice(0, 12);
      return value.slice(0, 5000).replace(AADHAAR_LIKE, "");
    }
    if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
    return undefined;
  };
  const result = clean(data);
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_DRAFT_BYTES) throw httpError(413, "The draft is too large to save.");
  return result;
};

const summaryOf = (data) => {
  const personal = data.personal || {};
  const displayName = [personal.firstName, personal.middleName, personal.lastName].map((part) => String(part || "").trim()).filter(Boolean).join(" ");
  return { displayName: displayName.slice(0, 200), employeeCode: String(data.job?.employeeId || data.employeeId || "").trim().slice(0, 50) };
};

const cleanStatus = (status) => {
  const out = {};
  if (status && typeof status === "object") {
    for (const [key, value] of Object.entries(status)) if (/^[a-z]{2,20}$/.test(key) && SECTION_STATUSES.has(value)) out[key] = value;
  }
  return out;
};

const view = (draft, data) => ({
  _id: draft._id,
  revision: draft.revision,
  displayName: draft.displayName,
  employeeCode: draft.employeeCode,
  sectionStatus: draft.sectionStatus || {},
  createdBy: draft.createdBy,
  updatedBy: draft.updatedBy,
  createdAt: draft.createdAt,
  updatedAt: draft.updatedAt,
  ...(data === undefined ? {} : { data }),
});

const assertId = (id) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(400, "Invalid draft.");
};

export const listDrafts = async () => {
  const drafts = await EmployeeDraft.find().sort({ updatedAt: -1 }).limit(50).populate("createdBy updatedBy", "name").lean();
  return { drafts: drafts.map((draft) => view(draft)) };
};

export const getDraft = async (id) => {
  assertId(id);
  const draft = await EmployeeDraft.findById(id).select("+data").populate("createdBy updatedBy", "name").lean();
  if (!draft) throw httpError(404, "Draft not found.");
  let data = {};
  try {
    data = JSON.parse(decrypt(draft.data) || "{}");
  } catch {
    throw httpError(500, "Could not read the draft.");
  }
  return view(draft, data);
};

export const createDraft = async (body = {}, userId) => {
  const data = sanitizeDraftData(body.data);
  const draft = await EmployeeDraft.create({
    data: encrypt(JSON.stringify(data)),
    ...summaryOf(data),
    sectionStatus: cleanStatus(body.sectionStatus),
    createdBy: userId,
    updatedBy: userId,
  });
  return view(draft.toObject());
};

// Autosave. body: { data, sectionStatus, revision } (revision: the one the
// form last loaded or saved).
export const saveDraft = async (id, body = {}, userId) => {
  assertId(id);
  const revision = Number(body.revision);
  if (!Number.isInteger(revision) || revision < 1) throw httpError(400, "Missing draft revision.");
  const data = sanitizeDraftData(body.data);
  const draft = await EmployeeDraft.findOneAndUpdate(
    { _id: id, revision },
    {
      $set: { data: encrypt(JSON.stringify(data)), ...summaryOf(data), sectionStatus: cleanStatus(body.sectionStatus), updatedBy: userId },
      $inc: { revision: 1 },
    },
    { returnDocument: "after" }
  ).lean();
  if (!draft) {
    if (!(await EmployeeDraft.exists({ _id: id }))) throw httpError(404, "Draft not found.");
    throw httpError(409, "This draft was changed in another window. Reload it to continue.");
  }
  return view(draft);
};

export const deleteDraft = async (id) => {
  assertId(id);
  const result = await EmployeeDraft.deleteOne({ _id: id });
  if (!result.deletedCount) throw httpError(404, "Draft not found.");
  return { message: "Draft deleted." };
};
