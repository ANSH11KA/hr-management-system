// Leave approval chain settings (rules in approvalChainRules.js).

import LeavePolicySetting from "../models/LeavePolicySetting.js";
import Role from "../../users/models/Role.js";
import { describeChain, normaliseApprovalChain } from "./approvalChainRules.js";

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

const activeRoles = async () => {
  const roles = await Role.find({ isActive: { $ne: false } }).select("name").sort({ name: 1 }).lean();
  return roles.map((role) => ({ _id: String(role._id), name: role.name }));
};

// The configured chain ([] = the default one-step review).
export const loadApprovalChain = async (session = null) => {
  const setting = await LeavePolicySetting.findOne({ key: "default" }).select("approvalChain").session(session).lean();
  return (setting?.approvalChain || []).map((level) => ({ kind: level.kind, role: level.role ? String(level.role) : null, label: level.label || "" }));
};

// GET /leave-policy/approval-chain
export const getApprovalChainSettings = async () => {
  const [chain, roles] = await Promise.all([loadApprovalChain(), activeRoles()]);
  return { chain, roles, summary: describeChain(chain) };
};

// PUT /leave-policy/approval-chain { chain: [{ kind, role? }] }
// Applies to requests submitted from now on.
export const saveApprovalChain = async (body = {}, user) => {
  const roles = await activeRoles();
  const { errors, values } = normaliseApprovalChain(body.chain, new Map(roles.map((role) => [role._id, role.name])));
  if (Object.keys(errors).length) {
    const messages = Object.values(errors);
    throw httpError(400, messages.length === 1 ? messages[0] : `Please fix ${messages.length} levels.`, errors);
  }
  await LeavePolicySetting.updateOne(
    { key: "default" },
    { $set: { approvalChain: values, updatedBy: user._id }, $setOnInsert: { key: "default" } },
    { upsert: true }
  );
  return getApprovalChainSettings();
};
