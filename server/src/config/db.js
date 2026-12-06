// config/db.js
import mongoose from "mongoose";

import { DB_PROFILE, attachDbProfiler } from "../shared/utils/dbProfiler.js";
import { assertConnectedDatabase, assertDatabaseBeforeConnect } from "./dbGuard.js";

// A one-off script (config/runScript.js): no warm pool (12 background TLS
// handshakes it never uses, which can stall on a slow network), and
// timeouts so a stalled operation fails with an error instead of hanging.
// socketTimeoutMS applies to operations in flight, not idle connections
// (a script waiting for typed input keeps its connection).
const SCRIPT_OPTIONS = { minPoolSize: 0, maxPoolSize: 2, serverSelectionTimeoutMS: 15000, connectTimeoutMS: 15000, socketTimeoutMS: 60000 };

export const connectDB = async ({ script = false } = {}) => {
  // Prints the database name; stops if EXPECTED_DB_NAME is set and differs.
  assertDatabaseBeforeConnect();
  await mongoose.connect(process.env.MONGO_URI, {
    // Open connections in the background right after connecting. A company
    // page runs up to ~12 queries in parallel; without warm connections the
    // first requests pay a TLS handshake to Atlas for each (seconds).
    ...(script ? SCRIPT_OPTIONS : { minPoolSize: 12 }),
    // DB_PROFILE=1: per-request query log (shared/utils/dbProfiler.js).
    ...(DB_PROFILE ? { monitorCommands: true } : {}),
  });
  await assertConnectedDatabase(mongoose.connection);
  attachDbProfiler(mongoose.connection.getClient());
  console.log(`MongoDB connected${DB_PROFILE ? " (DB_PROFILE on)" : ""}`);
};
