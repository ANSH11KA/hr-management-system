// Email transports behind one interface: { name, send({ to, subject, text }) }.
//
//   log  (default)  writes a one-line summary to the server log, sends
//                   nothing. The only transport possible on hrms_dev.
//   smtp            nodemailer with SMTP_* settings from env. Used only when
//                   EMAIL_TRANSPORT=smtp, NODE_ENV=production and the
//                   database is the production one; otherwise the log
//                   transport is used and a warning says why.
//
// Env: EMAIL_TRANSPORT (log | smtp), SMTP_HOST, SMTP_PORT, SMTP_SECURE
// (true for port 465), SMTP_USER, SMTP_PASS, EMAIL_FROM.
import nodemailer from "nodemailer";
import { dbNameFromUri } from "../../../config/dbGuard.js";
import { PROD_DB_NAME } from "../../../config/envTarget.js";
import { logger } from "../../../shared/utils/logger.js";

// a.person@example.com -> a***@example.com (logs never hold full addresses).
export const maskEmail = (email = "") => {
  const [local, domain] = String(email).split("@");
  return domain ? `${local.slice(0, 1)}***@${domain}` : "***";
};

export const logTransport = (log = (line) => logger.info(line)) => ({
  name: "log",
  send: async ({ to, subject, text = "" }) => {
    log(`[email:log] to=${maskEmail(to)} subject="${subject}" (${text.length} chars, not sent)`);
    return { delivered: false };
  },
});

export const smtpTransport = (env = process.env, create = nodemailer.createTransport) => {
  const port = Number(env.SMTP_PORT) || 587;
  const mailer = create({
    host: env.SMTP_HOST,
    port,
    secure: String(env.SMTP_SECURE || "").toLowerCase() === "true" || port === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return {
    name: "smtp",
    send: async ({ to, subject, text }) => {
      await mailer.sendMail({ from: env.EMAIL_FROM, to, subject, text });
      return { delivered: true };
    },
  };
};

// Which transport this process may use, and why. Pure apart from env.
export const transportChoice = (env = process.env) => {
  if (String(env.EMAIL_TRANSPORT || "log").toLowerCase() !== "smtp") return { kind: "log", reason: "" };
  const dbName = dbNameFromUri(env.MONGO_URI || "");
  if (env.NODE_ENV !== "production") return { kind: "log", reason: "EMAIL_TRANSPORT=smtp is used only with NODE_ENV=production." };
  if (dbName !== PROD_DB_NAME) return { kind: "log", reason: `EMAIL_TRANSPORT=smtp is refused on the database "${dbName || "unknown"}"; real email is sent only from ${PROD_DB_NAME}.` };
  const missing = ["SMTP_HOST", "EMAIL_FROM"].filter((key) => !env[key]);
  if (missing.length) return { kind: "log", reason: `EMAIL_TRANSPORT=smtp needs ${missing.join(" and ")}.` };
  return { kind: "smtp", reason: "" };
};

export const createTransport = (env = process.env, { warn = (line) => logger.warn(line) } = {}) => {
  const choice = transportChoice(env);
  if (choice.reason) warn(`Email: ${choice.reason} Using the log transport.`);
  return choice.kind === "smtp" ? smtpTransport(env) : logTransport();
};
