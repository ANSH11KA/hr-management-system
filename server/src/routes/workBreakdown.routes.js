// Work breakdown entries under a task or a daily-report line
// (docs/WORK_BREAKDOWN.md). Mounted from routes/index.js.
//
// Reading needs a task or DAR read permission; the handler then checks
// the parent's scope (404 outside it). Adding and changing one's own
// entries: work_breakdown.write. Manager remarks: work_breakdown.remark.
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as workEntries from "../modules/work-breakdown/controllers/workEntries.js";

const r = Router();

const readBreakdown = requireAnyPermission(
  "task_assignment.read",
  "task_assignment.team.read",
  "task_assignment.org.read",
  "dar.own.read",
  "dar.team.read",
  "dar.org.read"
);
const writeBreakdown = requirePermission("work_breakdown.write");

r.get("/work-entries", protect, readBreakdown, workEntries.listEntries);
r.get("/work-entries/summary", protect, readBreakdown, workEntries.summary);
r.post("/work-entries", protect, writeBreakdown, workEntries.createEntry);
r.patch("/work-entries/:id", protect, writeBreakdown, workEntries.updateEntry);
r.delete("/work-entries/:id", protect, writeBreakdown, workEntries.deleteEntry);
r.patch("/work-entries/:id/move", protect, writeBreakdown, workEntries.moveEntry);
r.patch("/work-entries/:id/manager-remark", protect, requirePermission("work_breakdown.remark"), workEntries.saveManagerRemark);

export default r;
