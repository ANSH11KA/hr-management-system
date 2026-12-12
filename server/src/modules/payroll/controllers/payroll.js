import mongoose from "mongoose";
import Employee from "../../../modules/employees/models/Employee.js";
import { settingsForCompany } from "../services/payrollSettingsService.js";
import SalaryStructure from "../../../modules/payroll/models/SalaryStructure.js";
import { salaryHistory } from "../services/assignmentService.js";

// =====================================
// HELPER
// =====================================

const sendError = (res, status, message) => {
  return res.status(status).json({ message });
};

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const getSalaryData = (body) => ({
  basicSalary: body.basicSalary,
  hra: body.hra ?? 0,
  allowances: Array.isArray(body.allowances) ? body.allowances : [],
  deductions: Array.isArray(body.deductions) ? body.deductions : [],
  notes: body.notes ?? "",
});

// =====================================
// LIST ALL SALARY STRUCTURES (HR)
// GET /api/payroll
// =====================================

export const listSalaryStructures = async (req, res, next) => {
  try {
    const salaries = await SalaryStructure.find()
      .populate({
        path: "employee",
        select: "employeeId department designation user",
        populate: {
          path: "user",
          select: "name email",
        },
      })
      .populate("createdBy", "name email")
      .sort({ effectiveFrom: -1 });

    return res.status(200).json({
      count: salaries.length,
      salaries,
    });
  } catch (error) {
    next(error);
  }
};

// =====================================
// GET SALARY HISTORY FOR ONE EMPLOYEE (HR)
// GET /api/payroll/employees/:employeeId
// =====================================

export const getEmployeeSalaryHistory = async (req, res, next) => {
  try {
    const { employeeId } = req.params;

    if (!isValidId(employeeId)) {
      return sendError(res, 400, "Invalid employee ID.");
    }

    const employee = await Employee.findById(employeeId).populate(
      "user",
      "name email"
    );

    if (!employee) {
      return sendError(res, 404, "Employee not found.");
    }

    const salaries = await SalaryStructure.find({
      employee: employee._id,
    })
      .populate("createdBy", "name email")
      .sort({ effectiveFrom: -1 });

    return res.status(200).json({
      employee,
      salaries,
    });
  } catch (error) {
    next(error);
  }
};

// =====================================
// GET OWN SALARY (EMPLOYEE)
// GET /api/payroll/me
// =====================================

export const getMySalary = async (req, res, next) => {
  try {
    if (!req.employee) {
      return sendError(res, 404, "Employee profile not found.");
    }

    const today = new Date();

    const salaries = await SalaryStructure.find({
      employee: req.employee._id,
    })
      .populate("createdBy", "name email")
      .sort({ effectiveFrom: -1 });

    const currentSalary = salaries.find((salary) => {
      const startDate = new Date(salary.effectiveFrom);
      const endDate = salary.effectiveTo
        ? new Date(salary.effectiveTo)
        : null;

      return (
        startDate <= today &&
        (!endDate || endDate >= today) &&
        salary.status !== "Inactive"
      );
    });

    // Salary assignments (the source since Day 6); the old structures stay
    // as legacy records.
    const { current, upcoming, assignments } = await salaryHistory(req.employee._id);
    const strip = (a) => (a ? { ...a, history: undefined, createdBy: undefined, basis: undefined, lines: undefined } : a);

    // The company's payroll mode decides how My Salary describes the pay.
    const mode = req.employee.company ? (await settingsForCompany(req.employee.company)).mode : "statutory";

    return res.status(200).json({
      mode,
      assignment: strip(current),
      upcoming: upcoming.map(strip),
      assignments: assignments.map(strip),
      currentSalary: currentSalary || null,
      history: salaries,
    });
  } catch (error) {
    next(error);
  }
};

// =====================================
// OLD SALARY STRUCTURES ARE READ-ONLY
// POST /api/payroll/salary-structures, PUT /api/payroll/salary-structures/:id
// Salaries are set with salary assignments (POST /api/payroll/assignments);
// the old records stay readable.
// =====================================

const readOnly = (req, res) =>
  sendError(res, 410, "Old salary structures are read-only. Set salaries with a salary assignment (Payroll > Salaries).");

export const createSalaryStructure = readOnly;
export const updateSalaryStructure = readOnly;