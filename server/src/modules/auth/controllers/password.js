// Forgot password and Change my password (docs/PASSWORD_RESET.md).
// POST /auth/password-reset/request   { email }                       public
// POST /auth/password-reset/confirm   { email, resetCode, password }  public
// POST /auth/change-password          { currentPassword, newPassword, confirmPassword }  signed in
// Rate limits per IP and per account in app.js (config/rateLimits.js).
import { wrap } from "../../../shared/utils/wrap.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";
import { loginPathFor } from "../../users/services/accessLevel.js";
import { changeOwnPassword, requestResetCode, resetWithCode } from "../services/passwordService.js";
import { generateToken } from "./auth.js";

export const requestReset = wrap(async (req, res) => {
  const { email } = req.body || {};
  return res.json(await requestResetCode({ email }));
});

export const confirmReset = wrap(async (req, res) => {
  const { email, resetCode, password } = req.body || {};
  const { message, userId } = await resetWithCode({ email, resetCode, password });
  return res.json({ message, loginPath: loginPathFor(await getUserPermissionCodes(userId)) });
});

// Only the signed-in user's own account (req.user); the body can't name another.
export const changePassword = wrap(async (req, res) => {
  const { currentPassword, newPassword, confirmPassword } = req.body || {};
  const { message, userId } = await changeOwnPassword({ userId: req.user._id, currentPassword, newPassword, confirmPassword });
  // This session carries on with a new token; older ones are refused.
  return res.json({ message, token: generateToken({ _id: userId }) });
});
