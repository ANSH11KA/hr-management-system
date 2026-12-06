// Which environment file a local process loads. Pure (tested); the loading
// itself is in loadEnv.js.
//
//   default                       .env.development.local (hrms_dev)
//   HRMS_TARGET=production        .env.production.local, only when started
//                                 through scripts-dev/prod.mjs (npm run
//                                 dev:prod / npm run prod -- <script>), which
//                                 asks you to type the database name and
//                                 passes it on as HRMS_PROD_CONFIRMED
//   MONGO_URI already set         no file (Render and other hosts set the
//                                 variables themselves)

export const DEV_FILE = ".env.development.local";
export const PROD_FILE = ".env.production.local";
export const DEV_DB_NAME = "hrms_dev";

// -> { file: string | null, target: "development" | "production" | "preset" }
export const envFileFor = (env = {}) => {
  if (env.MONGO_URI) return { file: null, target: "preset" };
  if (env.HRMS_TARGET === "production") return { file: PROD_FILE, target: "production" };
  if (env.HRMS_TARGET && env.HRMS_TARGET !== "development") {
    throw new Error(`HRMS_TARGET must be "development" or "production", not "${env.HRMS_TARGET}".`);
  }
  return { file: DEV_FILE, target: "development" };
};

export const PROD_DB_NAME = "hrms";

// The seed deletes users, employees, attendance, reports and leave. It runs
// only on a development database: EXPECTED_DB_NAME set (only the dev file
// sets it) and equal to the target, never "hrms", never a production run.
// There is no override. Returns the reason it refuses, or "".
export const seedRefusal = (env, dbName) => {
  if (env.HRMS_TARGET === "production" || env.NODE_ENV === "production") {
    return "The seed never runs against production.";
  }
  if (dbName === PROD_DB_NAME) return `The seed never runs against "${PROD_DB_NAME}" (production).`;
  if (!env.EXPECTED_DB_NAME || env.EXPECTED_DB_NAME !== dbName) {
    return `The seed only runs on a development database named in EXPECTED_DB_NAME (.env.development.local); this is "${dbName}".`;
  }
  return "";
};

// After loading the production file: it must have been confirmed for this
// very database.
export const assertProductionConfirmed = (env, dbName) => {
  if (env.HRMS_PROD_CONFIRMED !== dbName) {
    throw new Error(
      `Refusing to use the production database "${dbName}" without confirmation. ` +
        "Use npm run dev:prod, or npm run prod -- <script>, which ask you to type its name."
    );
  }
};
