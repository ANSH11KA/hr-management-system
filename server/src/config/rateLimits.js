import { logger } from "../shared/utils/logger.js";

// Rate limits for the sensitive auth endpoints (used in app.js).
//
// The defaults are the production values and must not change without a
// deliberate decision (test/rateLimits.test.js pins them). Each can be
// overridden by env, for local development only (e.g. smoke:dev creates
// many invites):
//   RATE_LIMIT_WINDOW_MINUTES   window for all three (default 15)
//   RATE_LIMIT_LOGIN_MAX        failed logins per IP per window (20)
//   RATE_LIMIT_INVITE_MAX       invite lookups/uses per IP per window (30)
//   RATE_LIMIT_DSC_REVEAL_MAX   wrong DSC reveal passwords per window (10)
//   RATE_LIMIT_RESET_REQUEST_MAX          reset codes asked for, per IP (10)
//   RATE_LIMIT_RESET_REQUEST_ACCOUNT_MAX  reset codes asked for, per email (5)
//   RATE_LIMIT_RESET_CHECK_MAX            failed code checks, per IP (20)
//   RATE_LIMIT_RESET_CHECK_ACCOUNT_MAX    failed code checks, per email (10)
//                                         (each code also dies after 5 wrong tries)
//   RATE_LIMIT_PASSWORD_CHANGE_MAX        failed "Change my password", per user (5)
// With NODE_ENV=production an override may only tighten a limit (a
// smaller max, a longer window); a looser one is ignored with a warning.

export const RATE_LIMIT_DEFAULTS = Object.freeze({
  windowMinutes: 15,
  login: Object.freeze({ limit: 20, skipSuccessfulRequests: true }),
  invite: Object.freeze({ limit: 30, skipSuccessfulRequests: false }),
  dscReveal: Object.freeze({ limit: 10, skipSuccessfulRequests: true }),
  resetRequest: Object.freeze({ limit: 10, skipSuccessfulRequests: false }),
  resetRequestAccount: Object.freeze({ limit: 5, skipSuccessfulRequests: false }),
  resetCheck: Object.freeze({ limit: 20, skipSuccessfulRequests: true }),
  resetCheckAccount: Object.freeze({ limit: 10, skipSuccessfulRequests: true }),
  passwordChange: Object.freeze({ limit: 5, skipSuccessfulRequests: true }),
});

const ENV_KEYS = Object.freeze({
  login: "RATE_LIMIT_LOGIN_MAX",
  invite: "RATE_LIMIT_INVITE_MAX",
  dscReveal: "RATE_LIMIT_DSC_REVEAL_MAX",
  resetRequest: "RATE_LIMIT_RESET_REQUEST_MAX",
  resetRequestAccount: "RATE_LIMIT_RESET_REQUEST_ACCOUNT_MAX",
  resetCheck: "RATE_LIMIT_RESET_CHECK_MAX",
  resetCheckAccount: "RATE_LIMIT_RESET_CHECK_ACCOUNT_MAX",
  passwordChange: "RATE_LIMIT_PASSWORD_CHANGE_MAX",
});

// A whole number from 1 to `max`, or null (unset or invalid).
const positiveInt = (raw, max) => {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= max ? value : null;
};

// { windowMs, login: {...}, invite: {...}, dscReveal: {...}, overridden: [keys] }
export const rateLimitSettings = (env = process.env, { warn = (line) => logger.warn(line) } = {}) => {
  const production = env.NODE_ENV === "production";
  const overridden = [];

  let windowMinutes = RATE_LIMIT_DEFAULTS.windowMinutes;
  const rawWindow = env.RATE_LIMIT_WINDOW_MINUTES;
  const window = positiveInt(rawWindow, 24 * 60);
  if (rawWindow !== undefined && String(rawWindow).trim() !== "" && window === null) warn(`RATE_LIMIT_WINDOW_MINUTES="${rawWindow}" isn't valid; using ${windowMinutes}.`);
  if (window !== null) {
    if (production && window < windowMinutes) warn("RATE_LIMIT_WINDOW_MINUTES would loosen a production limit; ignored.");
    else {
      windowMinutes = window;
      overridden.push("RATE_LIMIT_WINDOW_MINUTES");
    }
  }

  const out = { windowMinutes, windowMs: windowMinutes * 60 * 1000, overridden };
  for (const [name, key] of Object.entries(ENV_KEYS)) {
    const fallback = RATE_LIMIT_DEFAULTS[name];
    const raw = env[key];
    const value = positiveInt(raw, 100000);
    let limit = fallback.limit;
    if (raw !== undefined && String(raw).trim() !== "" && value === null) warn(`${key}="${raw}" isn't valid; using ${limit}.`);
    if (value !== null) {
      if (production && value > fallback.limit) warn(`${key} would loosen a production limit; ignored.`);
      else {
        limit = value;
        overridden.push(key);
      }
    }
    out[name] = { limit, skipSuccessfulRequests: fallback.skipSuccessfulRequests };
  }
  return out;
};
