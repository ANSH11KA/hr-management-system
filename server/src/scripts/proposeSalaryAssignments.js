// Proposes a first salary assignment for each active employee who has none,
// from the old fields (services/proposalRules.js). HR reviews each proposal
// under Payroll > Salaries and confirms it (that creates the assignment) or
// rejects it. This script never creates an assignment.
//
//   node src/scripts/proposeSalaryAssignments.js             dry run (default): prints, writes nothing
//   node src/scripts/proposeSalaryAssignments.js --save      saves the proposals as pending
//
// hrms_dev only for now: refused on any other database. Prints no amounts
// in the log (only how many and from what), apart from the dry-run table
// when --show-amounts is given.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { runScript } from "../config/runScript.js";
import { dbNameFromUri } from "../config/dbGuard.js";
import { todayStr } from "../shared/utils/time.js";
import Employee from "../modules/employees/models/Employee.js";
import SalaryStructure from "../modules/payroll/models/SalaryStructure.js";
import SalaryAssignment from "../modules/payroll/models/SalaryAssignment.js";
import SalaryProposal from "../modules/payroll/models/SalaryProposal.js";
import SalaryTemplate from "../modules/payroll/models/SalaryTemplate.js";
import { planProposal } from "../modules/payroll/services/proposalRules.js";
import { formatInr } from "../modules/payroll/services/money.js";

const args = process.argv.slice(2);
const save = args.includes("--save");
const showAmounts = args.includes("--show-amounts");
const unknown = args.filter((a) => !["--save", "--dry-run", "--show-amounts"].includes(a));
if (unknown.length) {
  console.error(`Unknown option(s): ${unknown.join(" ")}. Use --dry-run (default), --save, --show-amounts.`);
  process.exit(1);
}
const dbName = dbNameFromUri(process.env.MONGO_URI || "");
if (dbName !== "hrms_dev") {
  console.error(`Refused: this script runs only on hrms_dev for now (this is ${dbName || "an unknown database"}).`);
  process.exit(1);
}

mongoose.set("autoIndex", false);

await runScript("proposeSalaryAssignments", async () => {
  const today = todayStr();
  const employees = await Employee.find({ employmentStatus: { $in: ["active", "probation"] } })
    .select("+salary +annualCtc employeeId company joiningDate personal.firstName personal.lastName")
    .sort({ employeeId: 1 })
    .lean();
  const assigned = new Set((await SalaryAssignment.distinct("employee", { employee: { $in: employees.map((e) => e._id) } })).map(String));
  const pending = new Set((await SalaryProposal.distinct("employee", { status: "pending" })).map(String));
  const templates = await SalaryTemplate.find({ active: true }).select("company isDefault name").sort({ isDefault: -1, name: 1 }).lean();
  const templateFor = (company) => templates.find((t) => String(t.company) === String(company)) || null;

  const counts = { proposed: 0, alreadyAssigned: 0, alreadyProposed: 0, skipped: 0, noCompany: 0 };
  const bySource = {};
  const rows = [];
  for (const employee of employees) {
    const id = String(employee._id);
    if (assigned.has(id)) {
      counts.alreadyAssigned += 1;
      continue;
    }
    if (pending.has(id)) {
      counts.alreadyProposed += 1;
      continue;
    }
    if (!employee.company) {
      counts.noCompany += 1;
      continue;
    }
    const oldStructure = await SalaryStructure.findOne({ employee: employee._id, status: "Active" }).select("basicSalary hra allowances").lean();
    const plan = planProposal({ employee, oldStructure, today });
    const label = `${employee.employeeId || id}`;
    if (plan.skip) {
      counts.skipped += 1;
      rows.push(`  skip      ${label}: ${plan.skip}`);
      continue;
    }
    counts.proposed += 1;
    bySource[plan.source] = (bySource[plan.source] || 0) + 1;
    const template = templateFor(employee.company);
    rows.push(`  propose   ${label}: from ${plan.source.replace(/_/g, " ")}, from ${plan.effectiveFrom}, structure ${template?.name || "(none yet: HR chooses)"}${showAmounts ? `, ${formatInr(plan.annualCtc)} a year` : ""}`);
    if (save) {
      await SalaryProposal.create({
        employee: employee._id,
        company: employee.company,
        annualCtc: plan.annualCtc,
        source: plan.source,
        sourceNote: plan.sourceNote,
        template: template?._id || null,
        effectiveFrom: plan.effectiveFrom,
      });
    }
  }

  console.log(rows.join("\n") || "  (no employees)");
  console.log(
    `${save ? "" : "[dry run] "}${counts.proposed} proposal(s)${save ? " saved as pending" : " would be saved"}` +
      ` (${Object.entries(bySource).map(([k, v]) => `${v} from ${k.replace(/_/g, " ")}`).join(", ") || "none"}); ` +
      `${counts.alreadyAssigned} already have a salary, ${counts.alreadyProposed} already have a pending proposal, ` +
      `${counts.skipped} have nothing to propose from, ${counts.noCompany} have no company.`
  );
  console.log(save ? "No salary was assigned: HR confirms each proposal under Payroll > Salaries." : "Nothing was written. Run with --save to save the proposals for HR to review.");
});
