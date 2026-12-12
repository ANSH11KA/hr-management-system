// Reads only. Which key each stored encrypted value opens with, as counts:
// for every encrypted field, how many values are empty, plain text, open
// with the key in this environment, open with the code's fallback key, or
// open with neither. Run it before changing any data key on a host.
//
//   node src/scripts/checkDataKeys.js                       dev database (hrms_dev)
//   npm run prod -- src/scripts/checkDataKeys.js            production
//
// Prints counts only: no values, no names, no ids, no keys. Writes nothing
// (no updates, no index builds, no collections created).
//
// Keys and fallbacks, as the code uses them:
//   employee fields   EMPLOYEE_DATA_KEY   no fallback
//                     (modules/employees/utils/employeeEncryption.js)
//   company fields    COMPANY_DATA_KEY    falls back to EMPLOYEE_DATA_KEY when
//                     unset (shared/utils/secretField.js)
//   DSC secrets       DSC_SECRET_KEY      no fallback (shared/utils/dscSecret.js)
// Nothing stored is encrypted with JWT_SECRET; the unused Forgot password
// codes are hashed with it (counted at the end).
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { runScript } from "../config/runScript.js";
import { check } from "../config/dataKeyCheck.js";

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

await runScript("checkDataKeys", () => check(mongoose.connection.db));