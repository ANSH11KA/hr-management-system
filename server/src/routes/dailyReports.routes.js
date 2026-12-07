// Daily activity reports.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { createUpload } from "../middleware/uploadFactory.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as rep from "../modules/reports/controllers/report.js";
import * as darReview from "../modules/daily-reports/controllers/darReview.js";

const r = Router();

// =====================================
// DAILY ACTIVITY REPORTS (DAR)
// =====================================

// Scope: own (dar.own.read), team (dar.team.read), organisation
// (dar.org.read). Drafts are seen only by their owner. A draft or a report
// sent back for revision can be edited and (re)submitted on a later day.
// Reviews: in scope, never one's own (darRules, controller).
const readDar = requireAnyPermission("dar.own.read", "dar.team.read", "dar.org.read");
r.post("/reports", protect, requirePermission("dar.create"), requireEmployeeProfile, rep.createReport);
r.put("/reports/:id", protect, requirePermission("dar.update"), requireEmployeeProfile, rep.updateReport);
r.get("/reports/me", protect, requirePermission("dar.own.read"), requireEmployeeProfile, rep.myReports);
r.get("/reports/me/status", protect, requirePermission("dar.own.read"), requireEmployeeProfile, rep.myDarStatus);
r.get("/reports", protect, readDar, rep.listReports);
// Weekly / monthly report: ?week=YYYY-MM-DD | month=YYYY-MM | from=&to=, &format=csv
r.get("/reports/summary", protect, readDar, rep.darSummary);
r.get("/reports/:id", protect, readDar, rep.getReport);

// One decision on the whole report, optional remarks per line (in team or
// organisation scope, never one's own).
r.post("/reports/:id/review", protect, requirePermission("dar.review"), requireAnyPermission("dar.team.read", "dar.org.read"), darReview.reviewReport);

// Files: the owner adds them until the report is decided and removes their
// own while it is editable; anyone who can see the report downloads them.
const darAttachmentUpload = createUpload({ subdir: darReview.DAR_ATTACHMENT_DIR }).single("file");
r.post("/reports/:id/attachments", protect, requirePermission("dar.update"), requireEmployeeProfile, darAttachmentUpload, darReview.uploadReportAttachment);
r.get("/reports/:id/attachments/:attachmentId", protect, readDar, darReview.downloadReportAttachment);
r.delete("/reports/:id/attachments/:attachmentId", protect, requirePermission("dar.update"), darReview.removeReportAttachment);

export default r;
