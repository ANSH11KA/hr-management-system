// How account messages (a reset code, "your password was changed") reach
// the person. One small interface so SMS can be added later:
//
//   channel = { name, send({ user, subject, text }) -> Promise }
//
// Today the only channel is email, through the same transport as the
// notifications (notifications/services/emailTransport.js): real SMTP only
// on production with EMAIL_TRANSPORT=smtp; elsewhere the log transport,
// which writes the masked address, the subject and the length, never the
// text. The address is always the one already on the account.
//
// These messages ignore notification preferences: they are about the
// account itself.
import { createTransport } from "../../notifications/services/emailTransport.js";
import { appOrigin } from "../../notifications/services/emailChannel.js";

export const emailChannel = (transport = null) => {
  let mailer = transport;
  return {
    name: "email",
    send: async ({ user, subject, text }) => {
      if (!user?.email) return { delivered: false };
      if (!mailer) mailer = createTransport();
      return mailer.send({ to: user.email, subject, text });
    },
  };
};

// Replaced in tests (and by an SMS channel later).
export const accountChannel = { current: emailChannel() };

export const RESET_CODE_MINUTES = 10;

// The texts. Pure.
export const resetCodeMessage = (code, { origin = appOrigin() } = {}) => ({
  subject: "Your HRMS password reset code",
  text:
    `Your code to reset your HRMS password is ${code}\n\n` +
    `It works once, for ${RESET_CODE_MINUTES} minutes. Enter it on the sign-in page (${origin}/login) under "Forgot password?".\n\n` +
    "If you didn't ask for this, ignore this email: your password stays as it is.",
});

export const passwordChangedMessage = ({ how, at = new Date(), origin = appOrigin() }) => ({
  subject: "Your HRMS password was changed",
  text:
    `Your HRMS password was changed ${how === "reset" ? "with a reset code" : "from your account"} on ` +
    `${at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} (IST). ` +
    "Every other device was signed out.\n\n" +
    `If this wasn't you, reset your password now (${origin}/login, "Forgot password?") and tell HR.`,
});
