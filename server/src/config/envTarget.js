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
