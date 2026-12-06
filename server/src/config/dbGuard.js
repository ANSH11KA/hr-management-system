// Which database a connection string points at, and a guard against using
// the wrong one. EXPECTED_DB_NAME (set in .env.development.local) makes
// every process that connects print the database name first and stop if it
// is anything else. Never prints the connection string itself.

// Database name in a mongodb:// or mongodb+srv:// URI; MongoDB's default
// ("test") when the path is empty.
export const dbNameFromUri = (uri = "") => {
  const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/?([^?]*)/.exec(String(uri));
  if (!match) throw new Error("MONGO_URI is not a mongodb:// or mongodb+srv:// connection string.");
  return decodeURIComponent(match[1]) || "test";
};

// Before connecting: print the target and refuse a mismatch.
export const assertDatabaseBeforeConnect = (uri = process.env.MONGO_URI, expected = process.env.EXPECTED_DB_NAME) => {
  if (!uri) throw new Error("MONGO_URI is not configured.");
  const name = dbNameFromUri(uri);
  console.log(`Database: ${name}${expected ? ` (expected ${expected})` : ""}`);
  if (expected && name !== expected) {
    throw new Error(`Refusing to connect: database is "${name}", expected "${expected}".`);
  }
  return name;
};

// After connecting: the name the driver actually uses must match too.
export const assertConnectedDatabase = async (connection, expected = process.env.EXPECTED_DB_NAME) => {
  if (expected && connection.name !== expected) {
    await connection.close().catch(() => {});
    throw new Error(`Connected to "${connection.name}", expected "${expected}". Disconnected.`);
  }
};
