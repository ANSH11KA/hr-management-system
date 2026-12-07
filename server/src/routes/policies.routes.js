// Company policies and acknowledgements.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permission.js";
import * as policy from "../modules/policies/controllers/policy.js";
import { managePolicies, policyUpload } from "./shared.js";

const r = Router();

// =====================================
// COMPANY POLICIES
// policy.manage to manage (HR by default), policy.read to read
// =====================================

// HR: Create policy with optional PDF
r.post(
  "/policies",
  protect,
  managePolicies,
  policyUpload,
  policy.createPolicy
);

// HR: View all policies
r.get(
  "/policies",
  protect,
  managePolicies,
  policy.listPolicies
);

// Employee / Manager: View published policies
r.get(
  "/policies/employee",
  protect,
  requirePermission("policy.read"),
  policy.listPublishedPolicies
);

// HR / Employee / Manager: View or download policy PDF
r.get(
  "/policies/:id/document",
  protect,
  requirePermission("policy.read"),
  policy.getPolicyDocument
);

// HR: View individual policy
r.get(
  "/policies/:id",
  protect,
  managePolicies,
  policy.getPolicy
);

// HR: Edit policy and optionally replace PDF
r.put(
  "/policies/:id",
  protect,
  managePolicies,
  policyUpload,
  policy.updatePolicy
);

// HR: Deactivate policy
r.patch(
  "/policies/:id/deactivate",
  protect,
  managePolicies,
  policy.archivePolicy
);

// HR: publish a draft, publish a new version (employees acknowledge it
// again), archive
r.post("/policies/:id/publish", protect, managePolicies, policy.publishPolicy);
r.post("/policies/:id/versions", protect, managePolicies, policyUpload, policy.publishNewVersion);
r.patch("/policies/:id/archive", protect, managePolicies, policy.archivePolicy);

// Acknowledging the current version (the employee) and who has / hasn't
// (HR, ?format=csv)
r.post("/policies/:id/acknowledge", protect, requirePermission("policy.read"), requireEmployeeProfile, policy.acknowledgePolicy);
r.get("/policies/:id/acknowledgements", protect, managePolicies, policy.acknowledgementReport);

export default r;
