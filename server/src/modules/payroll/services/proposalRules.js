// A first salary assignment proposed from the old fields. Pure.
//
// Order: Employee.annualCtc (rupees) -> Employee.salary (taken as a monthly
// amount) x 12 -> the old active salary structure's monthly earnings
// (basic + HRA + allowances) x 12. The last two are gross, not CTC
// (employer contributions are not in them), which the note says.
// Starts on the 1st of the current month, or the joining date if later.
import { toPaise } from "./money.js";

const positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
const dateKey = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value || "").slice(0, 10));

export const planProposal = ({ employee, oldStructure = null, today }) => {
  const monthStart = `${today.slice(0, 7)}-01`;
  const joined = dateKey(employee.joiningDate);
  const effectiveFrom = joined && joined > monthStart ? joined : monthStart;
  const rupees = (value) => toPaise(Number(value).toFixed(2));
  if (positive(employee.annualCtc)) {
    return { annualCtc: rupees(employee.annualCtc), source: "annual_ctc", sourceNote: "From the annual CTC on the employee record.", effectiveFrom };
  }
  if (positive(employee.salary)) {
    return {
      annualCtc: rupees(Number(employee.salary) * 12),
      source: "salary_x12",
      sourceNote: "The old salary field x 12, taken as a monthly amount. Check it: it may have been annual, and it has no employer contributions.",
      effectiveFrom,
    };
  }
  if (oldStructure) {
    const monthly = Number(oldStructure.basicSalary || 0) + Number(oldStructure.hra || 0) + (oldStructure.allowances || []).reduce((t, a) => t + Number(a.amount || 0), 0);
    if (positive(monthly)) {
      return {
        annualCtc: rupees(monthly * 12),
        source: "old_structure_x12",
        sourceNote: "The old salary structure's monthly earnings (basic + HRA + allowances) x 12; employer contributions are not in it.",
        effectiveFrom,
      };
    }
  }
  return { skip: "No annual CTC, salary or old salary structure to propose from." };
};
