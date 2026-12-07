// Holidays and optional holidays.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permission.js";
import * as holiday from "../modules/attendance/controllers/holiday.js";

const r = Router();

// =====================================
// HOLIDAYS
// =====================================

// holiday.read (every default role): managers of holidays see all; others
// see those that apply to them.
r.get("/holidays", protect, requirePermission("holiday.read"), holiday.list);

// Choose / withdraw one's own optional holiday (Holiday.type "Optional")
r.post("/holidays/:id/choose", protect, requirePermission("holiday.read"), requireEmployeeProfile, holiday.choose);
r.delete("/holidays/:id/choose", protect, requirePermission("holiday.read"), requireEmployeeProfile, holiday.withdraw);

// HR (holiday.manage)
const manageHolidays = requirePermission("holiday.manage");
r.post("/holidays", protect, manageHolidays, holiday.create);
r.put("/holidays/:id", protect, manageHolidays, holiday.update);
r.delete("/holidays/:id", protect, manageHolidays, holiday.remove);

export default r;
