// Team help requests.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requireAnyPermission } from "../middleware/permission.js";
import * as teamHelpRequest from "../modules/tasks/controllers/teamHelpRequest.js";

const r = Router();

// =====================================
// TEAM HELP REQUEST ROUTES
// =====================================

// Scope: help_request.org.read everything; otherwise requests the user
// made, helps on or reviews (helpRequestRules). The requester creates and
// cancels (help_request.create); the helper answers and reports progress
// (help_request.respond); the helper's manager, or HR when nobody can,
// approves, rejects and revokes (help_request.manage). Nobody acts on
// their own request.
const readHelp = requireAnyPermission("help_request.read", "help_request.org.read");
const askHelp = requireAnyPermission("help_request.create");
const giveHelp = requireAnyPermission("help_request.respond");
const reviewHelp = requireAnyPermission("help_request.manage");

r.get("/help-requests", protect, readHelp, teamHelpRequest.listHelpRequests);
r.get("/help-requests/team-members", protect, askHelp, requireEmployeeProfile, teamHelpRequest.listTeamMembers);
r.get("/help-requests/contributions", protect, readHelp, teamHelpRequest.helperContributions);
r.post("/help-requests", protect, askHelp, requireEmployeeProfile, teamHelpRequest.createHelpRequest);
r.patch("/help-requests/:id/helper-response", protect, giveHelp, requireEmployeeProfile, teamHelpRequest.respondToHelpRequest);
r.patch("/help-requests/:id/progress", protect, giveHelp, requireEmployeeProfile, teamHelpRequest.updateHelpProgress);
r.patch("/help-requests/:id/manager-response", protect, reviewHelp, teamHelpRequest.respondToManagerHelpRequest);
r.patch("/help-requests/:id/revoke", protect, reviewHelp, teamHelpRequest.revokeHelpRequest);
r.patch("/help-requests/:id/cancel", protect, askHelp, requireEmployeeProfile, teamHelpRequest.cancelHelpRequest);

export default r;
