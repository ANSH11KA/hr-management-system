// Company policies: drafts, publishing, versions, archiving, audience.
// Rules: policyRules.js. Files: private_uploads/policies (upload factory).
import fs from "fs/promises";
import path from "path";

import Policy from "../models/Policy.js";
import { resolveUploadPath, removeUploadedFile } from "../../../middleware/uploadFactory.js";
import { dateStr, objectId, text } from "../../../shared/validation/inputs.js";
import {
  assertCategory,
  assertEditable,
  assertTransition,
  audienceIncludes,
  currentVersionOf,
  displayStatus,
  inEffect,
  policyView,
  versionSnapshot,
} from "./policyRules.js";

export const POLICY_UPLOAD_DIR = "policies";
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// --------------------------------------------------
// Input
// --------------------------------------------------

// Multipart forms send everything as text: audience may arrive as JSON.
export const parseAudience = (raw) => {
  if (raw === undefined) return undefined;
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      throw fail(400, "Audience must be valid JSON.");
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail(400, "Audience must be { companies, departments, locations }.");
  const list = (key) => {
    const items = value[key] ?? [];
    if (!Array.isArray(items)) throw fail(400, `Audience ${key} must be a list.`);
    return items;
  };
  return {
    companies: [...new Set(list("companies").map((id) => objectId(id, { label: "Audience company", required: true })))],
    departments: [...new Set(list("departments").map((d) => text(d, { label: "Audience department", max: 100, required: true })))],
    locations: [...new Set(list("locations").map((id) => objectId(id, { label: "Audience location", required: true })))],
  };
};

// Effective date: YYYY-MM-DD, "" or null clears it.
const parseEffectiveDate = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return new Date(`${dateStr(value, { label: "Effective date", required: true })}T00:00:00+05:30`);
};

// The fields sent, cleaned. Status is handled separately.
export const parsePolicyInput = (body = {}, { current = null, creating = false } = {}) => {
  const out = {};
  const title = text(body.title, { label: "Title", max: 180, required: creating });
  if (title !== undefined) out.title = title;
  const description = text(body.description, { label: "Description", max: 500 });
  if (description !== undefined) out.description = description;
  const content = text(body.content, { label: "Policy content", max: 200000 });
  if (content !== undefined) out.content = content;
  const category = assertCategory(body.category ?? (creating ? "Other" : undefined), { current: current?.category });
  if (category !== undefined) out.category = category;
  const effectiveDate = parseEffectiveDate(body.effectiveDate);
  if (effectiveDate !== undefined) out.effectiveDate = effectiveDate;
  const audience = parseAudience(body.audience);
  if (audience !== undefined) out.audience = audience;
  return out;
};

// Checks the stored file really is a PDF (its first bytes, not only the
// name or type the browser sent).
export const assertPdf = async (file) => {
  if (!file) return;
  let handle;
  try {
    handle = await fs.open(file.path, "r");
    const header = Buffer.alloc(5);
    const { bytesRead } = await handle.read(header, 0, 5, 0);
    if (bytesRead !== 5 || header.toString("ascii") !== "%PDF-") throw new Error("not a pdf");
  } catch {
    await removeUploadedFile(file);
    throw fail(400, "Invalid PDF file. Please upload a valid PDF document.");
  } finally {
    if (handle) await handle.close();
  }
};

const attachmentOf = (file) =>
  file ? { fileName: path.basename(file.originalname || "policy.pdf"), filePath: file.filename, mimeType: "application/pdf", fileSize: file.size } : undefined;

const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const plainAudience = (audience = {}) => ({
  companies: (audience.companies || []).map(String),
  departments: [...(audience.departments || [])],
  locations: (audience.locations || []).map(String),
});
const comparable = (policy, field) => {
  if (field === "audience") return plainAudience(policy.audience);
  if (field === "effectiveDate") return policy.effectiveDate ? new Date(policy.effectiveDate).toISOString() : null;
  return policy[field];
};
const changedFields = (policy, input) =>
  Object.keys(input).filter((field) => {
    const next = field === "effectiveDate" ? (input[field] ? input[field].toISOString() : null) : input[field];
    return !sameValue(comparable(policy, field), next);
  });

const entry = (user, action, fromStatus, toStatus, version, note = "") => ({ action, fromStatus, toStatus, version, by: user?._id || null, at: new Date(), note });

// A draft's replaced file is removed unless a published version uses it.
const removeIfUnused = async (policy, filePath) => {
  if (!filePath || (policy.versions || []).some((v) => v.attachment?.filePath === filePath)) return;
  const full = resolveUploadPath(POLICY_UPLOAD_DIR, filePath);
  if (full) await fs.unlink(full).catch(() => {});
};

const load = async (id) => {
  objectId(id, { label: "Policy", required: true });
  const policy = await Policy.findById(id);
  if (!policy) throw fail(404, "Policy not found.");
  return policy;
};

// --------------------------------------------------
// Actions (HR: policy.manage)
// --------------------------------------------------

const publishInPlace = (policy, user, note = "") => {
  const from = displayStatus(policy.status);
  policy.status = assertTransition(policy, "publish");
  const now = new Date();
  policy.version = Math.max(currentVersionOf(policy), (policy.versions || []).at(-1)?.version || 0) + 1;
  policy.publishedAt = now;
  policy.versions.push(versionSnapshot(policy, { version: policy.version, by: user._id, at: now, changeNote: note || "First version" }));
  policy.history.push(entry(user, "published", from, "Published", policy.version, note));
};

export const createPolicy = async (body, file, user) => {
  try {
    await assertPdf(file);
    const input = parsePolicyInput(body, { creating: true });
    const policy = new Policy({ ...input, attachment: attachmentOf(file), status: "Draft", createdBy: user._id, history: [entry(user, "created", null, "Draft", null)] });
    if (!policy.content?.trim() && !policy.attachment?.filePath) throw fail(400, "Please provide policy content or upload a PDF document.");
    if (body.status === "Published") publishInPlace(policy, user, text(body.changeNote, { label: "Note", max: 1000 }) || "");
    else if (body.status && body.status !== "Draft") throw fail(400, "A new policy starts as Draft or Published.");
    await policy.save();
    return policy;
  } catch (error) {
    await removeUploadedFile(file);
    throw error;
  }
};

// Edits a draft freely; a published policy only in place (title,
// description, category, audience). body.status (older client): Published
// publishes a draft, Archived / Inactive archives.
export const updatePolicy = async (id, body, file, user) => {
  let policy;
  try {
    policy = await load(id);
    await assertPdf(file);
    const input = parsePolicyInput(body, { current: policy });
    const fields = changedFields(policy, input);
    const status = body.status;
    if (!fields.length && !file && (!status || displayStatus(status) === displayStatus(policy.status))) throw fail(400, "No changes provided.");
    if (fields.length || file) assertEditable(policy, fields, { hasFile: Boolean(file) });

    const oldFile = policy.attachment?.filePath;
    for (const field of fields) policy[field] = input[field];
    if (file) policy.attachment = attachmentOf(file);
    if (fields.length || file) {
      const editedFields = [...fields, ...(file ? ["document"] : [])];
      const note = displayStatus(policy.status) === "Published" ? `Changed without a new version: ${editedFields.join(", ")}` : `Edited: ${editedFields.join(", ")}`;
      policy.history.push(entry(user, "edited", displayStatus(policy.status), displayStatus(policy.status), currentVersionOf(policy) || null, note));
    }
    if (!policy.content?.trim() && !policy.attachment?.filePath) throw fail(400, "Please provide policy content or upload a PDF document.");

    if (status && displayStatus(status) !== displayStatus(policy.status)) {
      if (status === "Published") publishInPlace(policy, user, text(body.changeNote, { label: "Note", max: 1000 }) || "");
      else if (["Archived", "Inactive"].includes(status)) archiveInPlace(policy, user, text(body.reason, { label: "Reason", max: 1000 }) || "");
      else throw fail(409, "A published policy can't go back to draft; publish a new version or archive it.");
    }
    policy.updatedBy = user._id;
    await policy.save();
    if (file && oldFile && oldFile !== file.filename) await removeIfUnused(policy, oldFile);
    return policy;
  } catch (error) {
    await removeUploadedFile(file);
    throw error;
  }
};

export const publishPolicy = async (id, body, user) => {
  const policy = await load(id);
  publishInPlace(policy, user, text(body?.changeNote, { label: "Note", max: 1000 }) || "");
  policy.updatedBy = user._id;
  await policy.save();
  return policy;
};

// A new version of a published policy: new text, document and/or effective
// date, with a note saying what changed. Employees acknowledge it again.
export const publishNewVersion = async (id, body, file, user) => {
  try {
    const policy = await load(id);
    assertTransition(policy, "new_version");
    await assertPdf(file);
    const changeNote = text(body?.changeNote, { label: "What changed", max: 1000, required: true });
    const input = parsePolicyInput({ content: body?.content, effectiveDate: body?.effectiveDate, title: body?.title }, { current: policy });
    const fields = changedFields(policy, input);
    if (!fields.some((f) => ["content", "effectiveDate"].includes(f)) && !file) throw fail(400, "A new version needs new text, a new document or a new effective date.");
    for (const field of fields) policy[field] = input[field];
    if (file) policy.attachment = attachmentOf(file);
    if (!policy.content?.trim() && !policy.attachment?.filePath) throw fail(400, "Please provide policy content or upload a PDF document.");

    // Older published policies have no stored first version: keep it.
    if (!policy.versions.length && currentVersionOf(policy) === 1) {
      const original = await Policy.findById(policy._id).lean();
      policy.versions.push(versionSnapshot(original, { version: 1, by: original.createdBy, at: original.publishedAt || original.createdAt, changeNote: "First version" }));
    }
    const now = new Date();
    policy.version = currentVersionOf(policy) + 1;
    policy.publishedAt = now;
    policy.versions.push(versionSnapshot(policy, { version: policy.version, by: user._id, at: now, changeNote }));
    policy.history.push(entry(user, "new_version", "Published", "Published", policy.version, changeNote));
    policy.updatedBy = user._id;
    await policy.save();
    return policy;
  } catch (error) {
    await removeUploadedFile(file);
    throw error;
  }
};

const archiveInPlace = (policy, user, reason = "") => {
  const from = displayStatus(policy.status);
  policy.status = assertTransition(policy, "archive");
  policy.archivedAt = new Date();
  policy.history.push(entry(user, "archived", from, "Archived", currentVersionOf(policy) || null, reason));
};

export const archivePolicy = async (id, body, user) => {
  const policy = await load(id);
  archiveInPlace(policy, user, text(body?.reason, { label: "Reason", max: 1000 }) || "");
  policy.updatedBy = user._id;
  await policy.save();
  return policy;
};

// --------------------------------------------------
// Reading
// --------------------------------------------------

// Published policies in effect that include this employee (null: a user
// without an employee record sees only policies for everyone).
export const visibleTo = (policy, employee, today = new Date()) => inEffect(policy, today) && audienceIncludes(policy.audience, employee);

export const listPolicies = async ({ manager, publishedOnly, employee }) => {
  if (manager && !publishedOnly) {
    const all = await Policy.find({}).populate("createdBy", "name email").populate("updatedBy", "name email").sort({ publishedAt: -1, updatedAt: -1 }).limit(500).lean();
    return all.map((p) => policyView(p, { manager: true }));
  }
  const published = await Policy.find({ status: "Published" }).sort({ publishedAt: -1, updatedAt: -1 }).limit(500).lean();
  return published.filter((p) => visibleTo(p, employee)).map((p) => policyView(p));
};

export const getPolicy = async (id, { manager, employee }) => {
  const policy = await load(id);
  if (!manager && !visibleTo(policy, employee)) throw fail(404, "Policy not found.");
  if (manager) await policy.populate([{ path: "createdBy", select: "name email" }, { path: "updatedBy", select: "name email" }, { path: "history.by", select: "name" }]);
  return policyView(policy, { manager });
};

// The PDF of the current version, or (?version=n) an earlier one.
export const policyDocument = async (id, { manager, employee, version }) => {
  objectId(id, { label: "Policy", required: true });
  const policy = await Policy.findById(id).lean();
  if (!policy || (!manager && !visibleTo(policy, employee))) throw fail(404, "Policy not found or not available.");
  let attachment = policy.attachment;
  if (version !== undefined && version !== "") {
    const n = Number(version);
    const found = (policy.versions || []).find((v) => v.version === n);
    if (!found) throw fail(404, "That version doesn't exist.");
    attachment = found.attachment;
  }
  if (!attachment?.filePath) throw fail(404, "This policy has no PDF attachment.");
  const filePath = resolveUploadPath(POLICY_UPLOAD_DIR, attachment.filePath);
  if (!filePath) throw fail(404, "Policy document could not be found.");
  try {
    await fs.access(filePath);
  } catch {
    throw fail(404, "Policy document could not be found.");
  }
  return { filePath, downloadName: path.basename(attachment.fileName || "policy.pdf").replace(/["\\]/g, "_") };
};

// The current published version (0 if none or not found), to tell whether
// an update published something.
export const versionOf = async (id) => {
  if (!objectId(id, { label: "Policy" })) return 0;
  const policy = await Policy.findById(id).select("status version publishedAt").lean();
  return policy ? currentVersionOf(policy) : 0;
};
