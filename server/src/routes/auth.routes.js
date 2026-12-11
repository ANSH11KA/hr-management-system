// Sign-in, the current user, invite links.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import * as auth from "../modules/auth/controllers/auth.js";
import * as password from "../modules/auth/controllers/password.js";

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

// Forgot password (public) and Change my password (own account only; no
// permission needed). Rate limited per IP and per account in app.js.
r.post("/auth/password-reset/request", password.requestReset);
r.post("/auth/password-reset/confirm", password.confirmReset);
r.post("/auth/change-password", protect, password.changePassword);

export default r;
