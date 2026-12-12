// Celebrations (birthdays, work anniversaries) and awards.
// Mounted from routes/index.js (order matters there).
//
// Reading is open to every signed-in person (no permission); giving,
// changing and withdrawing awards needs award.manage (HR by default).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permission.js";
import * as celebrations from "../modules/celebrations/controllers/celebrations.js";

const r = Router();

r.get("/celebrations", protect, celebrations.celebrations);
// The signed-in person's own "hide my birthday" switch.
r.put("/celebrations/me", protect, requireEmployeeProfile, celebrations.myBirthday);
r.get("/celebrations/photo/:employeeId", protect, celebrations.photo);
r.post("/celebrations/wishes", protect, celebrations.wish);

r.get("/awards/current", protect, celebrations.current);
r.get("/awards/employee/:employeeId", protect, celebrations.forEmployee);
r.get("/awards/past", protect, celebrations.past);

const manageAwards = requirePermission("award.manage");
r.get("/awards", protect, manageAwards, celebrations.manageList);
// Active employees to choose a winner from (names only), so award.manage
// alone is enough to give an award.
r.get("/awards/employees", protect, manageAwards, celebrations.candidates);
r.post("/awards", protect, manageAwards, celebrations.give);
r.put("/awards/:id", protect, manageAwards, celebrations.update);
r.post("/awards/:id/withdraw", protect, manageAwards, celebrations.withdraw);
r.get("/awards/:id/history", protect, manageAwards, celebrations.history);

export default r;
