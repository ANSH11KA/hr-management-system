// Reads only. How many active (or probation) employees have no company:
// they appear on no company's Payroll > Salaries list and in no pay run.
// Run it before the first pay run; HR sets the company on each such
// employee's record (Employees, Employee Transfers, Correct a mistake).
//
//   node src/scripts/countEmployeesWithoutCompany.js                  dev database (hrms_dev)
//   npm run prod -- src/scripts/countEmployeesWithoutCompany.js       production
//
// Prints counts only: no names, employee ids or company names. Writes
// nothing: no updates, no index builds, no collections created.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { runScript } from "../config/runScript.js";
import { activeCompanyCounts } from "../modules/payroll/services/employeeCompanyCounts.js";

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

if (process.argv.length > 2) {
  console.error("Usage: node src/scripts/countEmployeesWithoutCompany.js (no options)");
  process.exit(1);
}

const main = async () => {
  const c = await activeCompanyCounts();
  console.log("Read only. Active and probation employees:");
  console.log(`  in all                    ${c.active}`);
  console.log(`  with a company            ${c.withCompany} (in ${c.companiesWithEmployees} of ${c.companies} companies)`);
  console.log(`  with no company           ${c.withoutCompany}`);
  if (c.unknownCompany) console.log(`  company no longer exists  ${c.unknownCompany}`);
  console.log(
    c.withoutCompany || c.unknownCompany
      ? "Not ready (the good result is 0): before the first pay run, HR sets the company on each of these employees' records (Employees, Employee Transfers, Correct a mistake)."
      : "Good result: every active employee has a company."
  );
  console.log("Nothing was written.");
};

await runScript("countEmployeesWithoutCompany", main);
