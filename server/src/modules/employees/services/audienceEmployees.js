// Active employees a policy or announcement is meant for (with their
// login, for notifications and read / acknowledgement reports).
import Employee from "../models/Employee.js";
import { audienceIncludes } from "../../../shared/utils/audience.js";

export const ACTIVE_EMPLOYMENT = Object.freeze(["active", "probation"]);

export const audienceEmployees = async (audience) => {
  const employees = await Employee.find({ employmentStatus: { $in: ACTIVE_EMPLOYMENT } })
    .select("employeeId personal.firstName personal.lastName department company businessUnitId locationId user")
    .populate("user", "name isActive")
    .lean();
  return employees.filter((e) => audienceIncludes(audience, e));
};

export const employeeName = (e) => [e?.personal?.firstName, e?.personal?.lastName].filter(Boolean).join(" ") || e?.user?.name || e?.employeeId || "Employee";
