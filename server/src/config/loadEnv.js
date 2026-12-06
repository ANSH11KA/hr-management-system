// Loads the environment for local runs: the development database by
// default, production only when confirmed (config/envTarget.js). Import it
// first (after config/dns.js) in every entry point: app.js, seed.js and
// each script.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

import { DEV_DB_NAME, assertProductionConfirmed, envFileFor } from "./envTarget.js";
import { dbNameFromUri } from "./dbGuard.js";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { file, target } = envFileFor(process.env);

if (file) {
  const full = path.join(serverDir, file);
  if (!fs.existsSync(full)) {
    throw new Error(`${file} not found in server/. See .env.example and CLAUDE.md (Environment).`);
  }
  dotenv.config({ path: full, quiet: true });

  if (target === "development") {
    // The dev file must point at the dev database; the guard in dbGuard.js
    // refuses anything else.
    process.env.EXPECTED_DB_NAME ||= DEV_DB_NAME;
  } else {
    assertProductionConfirmed(process.env, dbNameFromUri(process.env.MONGO_URI));
  }
}

export const ENV_TARGET = target;
