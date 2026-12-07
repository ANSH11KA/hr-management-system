// Company policies (services/policyService.js, rules: policyRules.js).
// HR (policy.manage) creates, edits, publishes, versions and archives;
// everyone (policy.read) reads the published policies meant for them.
import { wrap } from "../../../shared/utils/wrap.js";
import * as service from "../services/policyService.js";
import * as acks from "../services/policyAcknowledgements.js";
import { sendCsv } from "../../../shared/utils/csv.js";

// Tells the audience about a policy that just became published (a draft
// published, or a new version).
const announceIfPublished = (policy, before, user) => {
  if (policy.status === "Published" && policy.version !== before) acks.notifyPolicyPublished(policy, user);
};

// Drafts, archived policies and the history: policy.manage (HR by
// default), from the permissions the route set, not the role name.
const isManager = (req) => (req.permissions || []).includes("policy.manage");

export const createPolicy = wrap(async (req, res) => {
  const policy = await service.createPolicy(req.body, req.file, req.user);
  announceIfPublished(policy, 0, req.user);
  res.status(201).json({ message: "Policy created successfully.", policy });
});

// GET /policies (policy.manage: every policy) and GET /policies/employee
// (published, in effect and meant for the viewer, whoever asks).
export const listPolicies = wrap(async (req, res) => {
  const policies = await service.listPolicies({ manager: isManager(req), publishedOnly: false, employee: req.employee });
  res.json({ count: policies.length, policies });
});

export const listPublishedPolicies = wrap(async (req, res) => {
  const visible = await service.listPolicies({ manager: isManager(req), publishedOnly: true, employee: req.employee });
  // Whether the viewer acknowledged the current version of each.
  const mine = await acks.myAcknowledgements(req.employee?._id, visible.map((p) => p._id));
  const policies = acks.withAcknowledgement(visible, mine);
  res.json({ count: policies.length, policies });
});

export const getPolicy = wrap(async (req, res) => {
  res.json({ policy: await service.getPolicy(req.params.id, { manager: isManager(req), employee: req.employee }) });
});

export const updatePolicy = wrap(async (req, res) => {
  const before = await service.versionOf(req.params.id);
  const policy = await service.updatePolicy(req.params.id, req.body, req.file, req.user);
  announceIfPublished(policy, before, req.user);
  res.json({ message: "Policy updated successfully.", policy });
});

// POST /policies/:id/publish { changeNote }
export const publishPolicy = wrap(async (req, res) => {
  const policy = await service.publishPolicy(req.params.id, req.body, req.user);
  announceIfPublished(policy, 0, req.user);
  res.json({ message: "Policy published.", policy });
});

// POST /policies/:id/versions { changeNote, content, effectiveDate } + document
export const publishNewVersion = wrap(async (req, res) => {
  const policy = await service.publishNewVersion(req.params.id, req.body, req.file, req.user);
  announceIfPublished(policy, policy.version - 1, req.user);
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

// POST /policies/:id/acknowledge: the viewer acknowledges the current
// version (once per version; again returns the first acknowledgement).
export const acknowledgePolicy = wrap(async (req, res) => {
  const out = await acks.acknowledgePolicy(req.params.id, { employee: req.employee, user: req.user });
  res.status(out.created ? 201 : 200).json({ message: out.created ? "Policy acknowledged." : "Already acknowledged.", ...out });
});

// GET /policies/:id/acknowledgements[?version=n][&format=csv] (HR): who in
// the audience has and hasn't acknowledged, the pending ones first.
export const acknowledgementReport = wrap(async (req, res) => {
  const report = await acks.acknowledgementReport(req.params.id, { version: req.query.version });
  if (req.query.format === "csv") return sendCsv(res, `policy-acknowledgements-v${report.version}.csv`, acks.acknowledgementCsv(report));
  res.json(report);
});
