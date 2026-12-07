// DAR review (one decision on the whole report, optional remarks per
// line) and files. Rules: daily-reports/services/darRules.js.
import fs from "fs";

import DailyReport from "../models/DailyReport.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { objectId, oneOf, text } from "../../../shared/validation/inputs.js";
import { removeUploadedFile, resolveUploadPath } from "../../../middleware/uploadFactory.js";
import { inScope } from "../../employees/services/teamScope.js";
import { darScope, reportPopulateOptions } from "../../reports/controllers/report.js";
import { notifyDarEvent } from "../services/darNotifications.js";
import {
  REVIEW_DECISIONS,
  assertCanAttachToReport,
  assertCanRemoveFromReport,
  assertCanReviewReport,
  assertReviewRemarks,
  lineRemarksMap,
  reviewOutcome,
} from "../services/darRules.js";

export const DAR_ATTACHMENT_DIR = "dar-attachments";

const notFound = (message = "Report not found.") => Object.assign(new Error(message), { statusCode: 404 });

// A report the user can see: in scope, and a draft only for its owner.
const loadVisible = async (req) => {
  objectId(req.params.id, { label: "Report", required: true });
  const report = await DailyReport.findById(req.params.id);
  if (!report) throw notFound();
  const own = req.employee && String(report.employee) === String(req.employee._id);
  if (!own && report.overallStatus === "Draft") throw notFound();
  const { employeeIds } = await darScope(req);
  if (!inScope(employeeIds, report.employee)) throw notFound();
  return report;
};

// =====================================
// REVIEW: POST /reports/:id/review
// { decision: approved | rejected | revision, remarks,
//   lineRemarks: [{ taskEntryId, remarks }] }
// Remarks are required unless approving. In scope, never one's own.
// =====================================

export const reviewReport = wrap(async (req, res) => {
  objectId(req.params.id, { label: "Report", required: true });
  const decision = oneOf(req.body?.decision, REVIEW_DECISIONS, { label: "Decision", required: true });
  const remarks = text(req.body?.remarks, { label: "Remarks", max: 2000 }) || "";
  assertReviewRemarks(decision, remarks);

  const report = await DailyReport.findById(req.params.id);
  if (!report || report.overallStatus === "Draft") throw notFound();
  const { level, employeeIds } = await darScope(req);
  assertCanReviewReport({ report, employee: req.employee, level, employeeIds });
  const notes = lineRemarksMap(req.body?.lineRemarks, report.tasks);
  const outcome = reviewOutcome(decision);
  const now = new Date();
  const from = report.overallStatus;
  const reviewer = req.employee?._id || null;

  // Each line mirrors the decision; its remark is the reviewer's note on it.
  const tasks = report.tasks.map((line) => {
    const plain = typeof line.toObject === "function" ? line.toObject() : line;
    const review = plain.review || {};
    const note = notes.get(String(plain._id));
    return {
      ...plain,
      review: {
        ...review,
        status: outcome.lineStatus,
        reviewedBy: reviewer,
        reviewedAt: now,
        remarks: note ?? review.remarks ?? "",
        reviewHistory: [...(review.reviewHistory || []), { action: outcome.lineStatus, performedBy: reviewer, remarks: note || "", timestamp: now }],
      },
    };
  });

  // Only if nobody decided in the meantime.
  const updated = await DailyReport.findOneAndUpdate(
    { _id: report._id, overallStatus: from },
    {
      $set: {
        overallStatus: outcome.status,
        tasks,
        review: { decision, remarks, by: req.user._id, byEmployee: reviewer, at: now },
      },
      $push: { history: { action: outcome.action, fromStatus: from, toStatus: outcome.status, by: req.user._id, byEmployee: reviewer, note: remarks, at: now } },
    },
    { returnDocument: "after" }
  );
  if (!updated) return res.status(409).json({ message: "This DAR was already reviewed." });

  await notifyDarEvent(decision, updated, { actorUser: req.user, remarks });
  if (typeof updated.populate === "function") await updated.populate(reportPopulateOptions);
  const messages = { approved: "DAR approved.", rejected: "DAR rejected.", revision: "DAR sent back for revision." };
  return res.json({ message: messages[decision], report: updated });
});

// =====================================
// FILES
// =====================================

export const uploadReportAttachment = wrap(async (req, res) => {
  const file = req.file;
  try {
    if (!file) return res.status(400).json({ message: "Choose a file to upload." });
    const report = await loadVisible(req);
    assertCanAttachToReport({ report, employee: req.employee });

    report.attachments.push({
      originalName: String(file.originalname || "file").slice(0, 200),
      storedName: file.filename,
      mimeType: file.mimetype,
      size: file.size,
      uploadedBy: req.user._id,
    });
    await report.save();
    return res.status(201).json({ message: "File added", attachment: report.attachments.at(-1) });
  } catch (error) {
    await removeUploadedFile(file);
    throw error;
  }
});

export const downloadReportAttachment = wrap(async (req, res) => {
  objectId(req.params.attachmentId, { label: "File", required: true });
  const report = await loadVisible(req);
  const attachment = report.attachments.id(req.params.attachmentId);
  if (!attachment || attachment.removedAt) return res.status(404).json({ message: "File not found" });

  const filePath = resolveUploadPath(DAR_ATTACHMENT_DIR, attachment.storedName);
  if (!filePath) return res.status(404).json({ message: "File not found" });
  try {
    await fs.promises.access(filePath, fs.constants.R_OK);
  } catch {
    return res.status(404).json({ message: "The file is missing." });
  }
  res.setHeader("Content-Type", attachment.mimeType || "application/octet-stream");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(attachment.originalName || "file")}`);
  return res.sendFile(filePath);
});

export const removeReportAttachment = wrap(async (req, res) => {
  objectId(req.params.attachmentId, { label: "File", required: true });
  const report = await loadVisible(req);
  const attachment = report.attachments.id(req.params.attachmentId);
  assertCanRemoveFromReport({ report, attachment, user: req.user });

  attachment.removedAt = new Date();
  attachment.removedBy = req.user._id;
  await report.save();
  const filePath = resolveUploadPath(DAR_ATTACHMENT_DIR, attachment.storedName);
  if (filePath) await removeUploadedFile({ path: filePath });
  return res.json({ message: "File removed" });
});
