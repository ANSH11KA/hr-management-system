// Sign-in, the current user, invite links.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import * as auth from "../modules/auth/controllers/auth.js";

const r = Router();

// =====================================
// AUTHENTICATION
// =====================================

r.post("/auth/login", auth.login);
r.post("/auth/manager-login", auth.managerLogin);
r.get("/auth/me", protect, auth.me);

// Set a password from an invite link (public, rate limited in app.js)
r.get("/auth/invite/:token", auth.inviteInfo);
r.post("/auth/invite/:token", auth.acceptInvite);

export default r;
