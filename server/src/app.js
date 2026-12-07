
// app.js
import "./config/dns.js";
import "./config/loadEnv.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { rateLimitSettings } from "./config/rateLimits.js";
import { connectDB } from "./config/db.js";
import routes from "./routes/index.js";
import { notFound, errorHandler } from "./middleware/error.js";
import { dbProfileMiddleware } from "./shared/utils/dbProfiler.js";
import { registerEmailChannel } from "./modules/notifications/services/emailChannel.js";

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

console.log("CORS allowed origins:", allowedOrigins);

app.use(helmet());

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }

      console.warn("Blocked CORS origin:", origin);
      return cb(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "100kb" }));

// Rate limits: production values by default, relaxed only by env in
// development (config/rateLimits.js).
const limits = rateLimitSettings();
if (limits.overridden.length) console.log("Rate limits overridden by env:", limits.overridden.join(", "));
const limiter = ({ limit, skipSuccessfulRequests }, message) =>
  rateLimit({
    windowMs: limits.windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: `${message} Please try again in ${limits.windowMinutes} minutes.` },
  });

// Login: failed attempts per IP.
app.use("/api/auth/login", limiter(limits.login, "Too many login attempts."));

// Invite links: looking up or using a token, per IP.
app.use("/api/auth/invite", limiter(limits.invite, "Too many attempts."));

// DSC secret reveals ask for the user's password again: limit wrong tries.
app.use("/api/organization/companies/:id/dscs/:dscId/reveal", limiter(limits.dscReveal, "Too many attempts."));
app.use("/api", dbProfileMiddleware, routes);

app.use(notFound);
app.use(errorHandler);

connectDB()
  .then(() => {
    app.listen(process.env.PORT || 5000, () => {
      console.log("API running");
    });
  })
  .catch((err) => {
    console.error("Database connection failed:", err.message);
    process.exit(1);
  });
