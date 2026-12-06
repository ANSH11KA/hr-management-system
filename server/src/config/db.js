// config/db.js
import mongoose from "mongoose";

import { DB_PROFILE, attachDbProfiler } from "../shared/utils/dbProfiler.js";
import { assertConnectedDatabase, assertDatabaseBeforeConnect } from "./dbGuard.js";

export const connectDB = async () => {
  // Prints the database name; stops if EXPECTED_DB_NAME is set and differs.
  assertDatabaseBeforeConnect();
  await mongoose.connect(process.env.MONGO_URI, {
    // Open connections in the background right after connecting. A company
    // page runs up to ~12 queries in parallel; without warm connections the
    // first requests pay a TLS handshake to Atlas for each (seconds).
    minPoolSize: 12,
    // DB_PROFILE=1: per-request query log (shared/utils/dbProfiler.js).
    ...(DB_PROFILE ? { monitorCommands: true } : {}),
  });
  await assertConnectedDatabase(mongoose.connection);
  attachDbProfiler(mongoose.connection.getClient());
  console.log(`MongoDB connected${DB_PROFILE ? " (DB_PROFILE on)" : ""}`);
};
