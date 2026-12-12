
// app.js
import "./config/dns.js";
import "./config/loadEnv.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { rateLimitSettings } from "./config/rateLimits.js";
import { byEmail, byUser } from "./config/rateLimitKeys.js";
import { connectDB } from "./config/db.js";
import routes from "./routes/index.js";
import { notFound, errorHandler } from "./middleware/error.js";
import { dbProfileMiddleware } from "./shared/utils/dbProfiler.js";
import { registerEmailChannel } from "./modules/notifications/services/emailChannel.js";
import { logger } from "./shared/utils/logger.js";
import { listenCallback } from "./config/listen.js";
import { requestContext } from "./middleware/requestContext.js";
import { defaultBody, rejectOperatorKeys } from "./middleware/bodyGuard.js";
import { jwtSecretProblem } from "./config/secretCheck.js";
import { storageConfigProblems } from "./shared/storage/storageConfig.js";
import { autorunSetting, startDailyJobs } from "./modules/notifications/jobs/jobScheduler.js";

// S5: no production start with a missing or short JWT_SECRET (the value
// itself is never logged).
const secretProblem = jwtSecretProblem();
if (secretProblem) {
  logger.error("Refusing to start in production", { reason: `${secretProblem} Generate 32 random bytes and set JWT_SECRET (docs/DAY7_PLAN.md, deploy step 3).` });
  process.exit(1);
}

// FILE_STORAGE / FILE_STORAGE_BUDGET_MB must be valid before any upload.
const storageProblems = storageConfigProblems();
if (storageProblems.length) {
  logger.error("Refusing to start: file storage settings", { reason: storageProblems.join(" ") });
  process.exit(1);
}

// JOBS_AUTORUN must be "on", "off" or unset.
const autorun = autorunSetting();
if (autorun.problem) {
  logger.error("Refusing to start: daily jobs setting", { reason: autorun.problem });
  process.exit(1);
}

// Notifications also go by email (log-only unless production SMTP is set).
registerEmailChannel();

const app = express();

app.set("trust proxy", 1);

// Allowed frontend origins
const clean = (s) => s.trim().replace(/\/+$/, "");

const fromEnv = (process.env.CLIENT_URL || "")
  .split(",")
  .map(clean)
  .filter(Boolean);

const allowedOrigins =
  process.env.NODE_ENV === "production"
    ? fromEnv
    : [...fromEnv, "http://localhost:5173"];

logger.info("CORS allowed origins", { origins: allowedOrigins });

// Request id and one log line per request (first, so every response has it).
app.use(requestContext());
app.use(helmet());

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }

      logger.warn("Blocked CORS origin", { origin });
      return cb(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
    exposedHeaders: ["X-Request-Id"],
  })
);

app.use(express.json({ limit: "100kb" }));
app.use(defaultBody, rejectOperatorKeys);

// Rate limits: production values by default, relaxed only by env in
// development (config/rateLimits.js).
const limits = rateLimitSettings();
if (limits.overridden.length) logger.info("Rate limits overridden by env", { settings: limits.overridden });
// keyGenerator: per IP by default; byEmail / byUser for per-account limits.
const limiter = ({ limit, skipSuccessfulRequests }, message, keyGenerator) =>
  rateLimit({
    windowMs: limits.windowMs,
    limit,
    skipSuccessfulRequests,
    ...(keyGenerator ? { keyGenerator } : {}),
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: `${message} Please try again in ${limits.windowMinutes} minutes.` },
  });

// Login: failed attempts per IP, one count shared by both sign-in pages
// (the manager login checks any account's password too).
app.use(["/api/auth/login", "/api/auth/manager-login"], limiter(limits.login, "Too many login attempts."));

// Invite links: looking up or using a token, per IP.
app.use("/api/auth/invite", limiter(limits.invite, "Too many attempts."));

// Forgot password: asking for codes (every request counts) and checking
// them (failed checks count), per IP and per email. Change my password:
// wrong current passwords, per user.
app.use("/api/auth/password-reset/request", limiter(limits.resetRequest, "Too many code requests."), limiter(limits.resetRequestAccount, "Too many code requests for this email.", byEmail));
app.use("/api/auth/password-reset/confirm", limiter(limits.resetCheck, "Too many attempts."), limiter(limits.resetCheckAccount, "Too many attempts for this email.", byEmail));
app.use("/api/auth/change-password", limiter(limits.passwordChange, "Too many attempts.", byUser));

// DSC secret reveals ask for the user's password again: limit wrong tries.
app.use("/api/organization/companies/:id/dscs/:dscId/reveal", limiter(limits.dscReveal, "Too many attempts."));
app.use("/api", dbProfileMiddleware, routes);

app.use(notFound);
app.use(errorHandler);

connectDB()
  .then(() => {
    const port = Number(process.env.PORT || 5000);
    app.listen(port, listenCallback(port));
    // The daily jobs, in the background (off outside production unless
    // JOBS_AUTORUN=on): never holds up start-up or a request.
    startDailyJobs();
  })
  .catch((err) => {
    logger.error("Database connection failed", { error: err });
    process.exit(1);
  });
