// Whether payroll may be approved while a statutory rule it used is still
// "Not verified". Only on a development database, by choice:
// PAYROLL_ALLOW_UNVERIFIED_RULES=true in .env.development.local. Ignored
// when NODE_ENV is production or the database is the production one, so
// it can never relax production.
import { dbNameFromUri } from "../../../config/dbGuard.js";

export const PROD_DB_NAME = "hrms";

export const allowUnverifiedRules = (env = process.env) =>
  env.PAYROLL_ALLOW_UNVERIFIED_RULES === "true" && env.NODE_ENV !== "production" && dbNameFromUri(env.MONGO_URI || "") !== PROD_DB_NAME;
