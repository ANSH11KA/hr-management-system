// Rules for src/scripts/resetPassword.js (pure, tested). The script itself
// reads the terminal and talks to the database.

import { newPasswordError } from "./inviteService.js";

export const RESET_MIN_LENGTH = 12;

// The password the old demo seed gave every account. Only ever compared
// against hashes (--list-default); never set.
export const OLD_SEED_PASSWORD = "Password@123";

// -> { mode: "reset", email } | { mode: "list-default" } | { error }
export const parseResetArgs = (argv = []) => {
  const flags = argv.filter((arg) => arg.startsWith("--"));
  const rest = argv.filter((arg) => !arg.startsWith("--"));
  const unknown = flags.filter((flag) => flag !== "--list-default");
  if (unknown.length) return { error: `Unknown option ${unknown[0]}.` };
  if (flags.includes("--list-default")) {
    return rest.length ? { error: "--list-default takes no email." } : { mode: "list-default" };
  }
  if (rest.length !== 1) return { error: "Give exactly one email." };
  const email = rest[0].trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "That isn't an email address." };
  return { mode: "reset", email };
};

// "" when the two entries match and the password is acceptable: at least
// 12 characters, plus the app's own rule (inviteService.newPasswordError:
// letters and a number, at most 128, not the email or name).
export const resetPasswordError = (password, confirm, user = {}) => {
  if (password !== confirm) return "The two entries don't match.";
  if (typeof password !== "string" || password.length < RESET_MIN_LENGTH) return `Use at least ${RESET_MIN_LENGTH} characters.`;
  if (password === OLD_SEED_PASSWORD) return "That's the old demo password.";
  return newPasswordError(password, user);
};

// Where it may run:
//   development  the default (.env.development.local, hrms_dev; dbGuard
//                refuses any other database), no confirmation
//   production   only through scripts-dev/prod.mjs, which asks for the
//                database name (loadEnv.js has already checked it)
// A MONGO_URI already in the environment ("preset", e.g. Render) is
// refused: it isn't clear which database that is.
export const resetTargetError = (envTarget) =>
  envTarget === "production" || envTarget === "development"
    ? ""
    : "This script runs on the dev database (node src/scripts/resetPassword.js <email>) or on production through: npm run prod -- src/scripts/resetPassword.js <email> (or --list-default). Unset MONGO_URI first.";
