// Company policies (services/policyService.js, rules: policyRules.js).
// HR (policy.manage) creates, edits, publishes, versions and archives;
// everyone (policy.read) reads the published policies meant for them.
import { wrap } from "../../../shared/utils/wrap.js";
import * as service from "../services/policyService.js";

// Drafts, archived policies and the history: policy.manage (HR by
// default), from the permissions the route set, not the role name.
const isManager = (req) => (req.permissions || []).includes("policy.manage");

export const createPolicy = wrap(async (req, res) => {
  const policy = await service.createPolicy(req.body, req.file, req.user);
  res.status(201).json({ message: "Policy created successfully.", policy });
});

// GET /policies (policy.manage: every policy) and GET /policies/employee
// (published, in effect and meant for the viewer, whoever asks).
export const listPolicies = wrap(async (req, res) => {
  const policies = await service.listPolicies({ manager: isManager(req), publishedOnly: false, employee: req.employee });
  res.json({ count: policies.length, policies });
});

export const listPublishedPolicies = wrap(async (req, res) => {
  const policies = await service.listPolicies({ manager: isManager(req), publishedOnly: true, employee: req.employee });
  res.json({ count: policies.length, policies });
});

export const getPolicy = wrap(async (req, res) => {
  res.json({ policy: await service.getPolicy(req.params.id, { manager: isManager(req), employee: req.employee }) });
});

export const updatePolicy = wrap(async (req, res) => {
  const policy = await service.updatePolicy(req.params.id, req.body, req.file, req.user);
  res.json({ message: "Policy updated successfully.", policy });
});

// POST /policies/:id/publish { changeNote }
export const publishPolicy = wrap(async (req, res) => {
  const policy = await service.publishPolicy(req.params.id, req.body, req.user);
  res.json({ message: "Policy published.", policy });
});

// POST /policies/:id/versions { changeNote, content, effectiveDate } + document
export const publishNewVersion = wrap(async (req, res) => {
  const policy = await service.publishNewVersion(req.params.id, req.body, req.file, req.user);
  res.status(201).json({ message: `Version ${policy.version} published.`, policy });
});

// PATCH /policies/:id/archive { reason } (and the older /deactivate)
export const archivePolicy = wrap(async (req, res) => {
  const policy = await service.archivePolicy(req.params.id, req.body, req.user);
  res.json({ message: "Policy archived.", policy });
});

// GET /policies/:id/document[?version=n][&download=true]
export const getPolicyDocument = wrap(async (req, res) => {
  const { filePath, downloadName } = await service.policyDocument(req.params.id, { manager: isManager(req), employee: req.employee, version: req.query.version });
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", "application/pdf");
  if (req.query.download === "true") return res.download(filePath, downloadName);
  res.setHeader("Content-Disposition", `inline; filename="${downloadName}"`);
  return res.sendFile(filePath);
});
