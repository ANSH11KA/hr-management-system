// Counts of active (or probation) employees by whether they have a company,
// for the read-only check before a pay run
// (scripts/countEmployeesWithoutCompany.js). Counts only.
import Employee from "../../employees/models/Employee.js";
import Company from "../../organization/models/Company.js";
import { ACTIVE_STATUSES } from "./assignmentService.js";

// Replaced by tests.
export const countDeps = {
  groups: () =>
    Employee.aggregate([{ $match: { employmentStatus: { $in: [...ACTIVE_STATUSES] } } }, { $group: { _id: "$company", n: { $sum: 1 } } }]),
  companyIds: () => Company.find({}).select("_id").lean(),
};

// -> { active, withCompany, withoutCompany, unknownCompany, companies, companiesWithEmployees }
export const summariseCompanyCounts = (groups, companyIds) => {
  const known = new Set(companyIds.map((c) => String(c._id)));
  let withCompany = 0;
  let withoutCompany = 0;
  let unknownCompany = 0;
  let companiesWithEmployees = 0;
  for (const group of groups) {
    if (group._id === null || group._id === undefined) withoutCompany += group.n;
    else if (known.has(String(group._id))) {
      withCompany += group.n;
      companiesWithEmployees += 1;
    } else unknownCompany += group.n;
  }
  return { active: withCompany + withoutCompany + unknownCompany, withCompany, withoutCompany, unknownCompany, companies: known.size, companiesWithEmployees };
};

export const activeCompanyCounts = async () => summariseCompanyCounts(await countDeps.groups(), await countDeps.companyIds());
