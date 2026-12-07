// Shifts.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permission.js";
import * as shift from "../modules/attendance/controllers/shift.js";

const r = Router();

// =====================================
// SHIFTS (shift.manage)
// =====================================

const manageShifts = requirePermission("shift.manage");
r.get("/shifts", protect, manageShifts, shift.list);
r.post("/shifts", protect, manageShifts, shift.create);
r.put("/shifts/:id", protect, manageShifts, shift.update);
r.delete("/shifts/:id", protect, manageShifts, shift.remove);
r.get("/shifts/:id/assignments", protect, manageShifts, shift.assignments);
r.put("/shifts/:id/assignments", protect, manageShifts, shift.assign);
r.get("/shifts/:id/candidates", protect, manageShifts, shift.candidates);

export default r;
