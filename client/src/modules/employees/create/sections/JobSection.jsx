import { useEffect, useState } from "react";

import { FieldGrid } from "../../../../components/form/FormField";
import Field from "./Field";
import { listCompanies } from "../../../organization/services/organizationService";
import { listDepartments } from "../../../organization/services/departmentService";
import { listDesignations } from "../../../organization/services/designationService";
import { listManagers } from "../employeeCreateService";
import { EMPLOYMENT_TYPES } from "../formModel";
import { SectionCard, StillNeeded } from "./SectionCard";
import { useAuth } from "../../../../hooks/useAuth";

const nameOf = (employee) =>
  [employee.personal?.firstName, employee.personal?.lastName].filter(Boolean).join(" ") || employee.user?.name || employee.employeeId;

// 4 Job & employment. Department and designation are free text with the
// company's records as suggestions (the employee record keeps names).
export default function JobSection({ form, bind, update, needed }) {
  // The offered CTC is salary data: only for salary.manage holders. The
  // salary itself is set later as a salary assignment (Payroll > Salaries).
  const { user } = useAuth() || {};
  const canSetCtc = Array.isArray(user?.permissions) && user.permissions.includes("salary.manage");
  const { job } = form;
  const [companies, setCompanies] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [managers, setManagers] = useState([]);

  useEffect(() => {
    let ignore = false;
    listCompanies("active")
      .then((data) => !ignore && setCompanies(data.companies || []))
      .catch(() => {});
    listManagers()
      .then((items) => !ignore && setManagers(items))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    let ignore = false;
    const filters = job.company ? { company: job.company, status: "active" } : { status: "active" };
    Promise.all([listDepartments(filters), listDesignations(filters)])
      .then(([deps, desigs]) => {
        if (ignore) return;
        setDepartments(deps);
        setDesignations(desigs);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [job.company]);

  const field = (name, label, extra = {}) => (
    <Field
      bind={bind}
      path={`job.${name}`}
      label={label}
      onValue={
        name === "manager"
          ? (value) => {
              const chosen = managers.find((manager) => manager._id === value);
              update("job.managerName", chosen ? nameOf(chosen) : "");
            }
          : undefined
      }
      {...extra}
    />
  );

  const suggestions = (items) => [...new Set(items.map((item) => item.name).filter(Boolean))].map((name) => ({ value: name, label: name }));

  return (
    <div className="space-y-4">
      <SectionCard title="Employment">
        <FieldGrid>
          {field("employeeId", "Employee ID", { size: "s", mono: true, maxLength: 30 })}
          {field("joiningDate", "Date of joining", { kind: "date" })}
          {field("employmentType", "Employment type", { kind: "select", options: EMPLOYMENT_TYPES, size: "s" })}
          {field("probationMonths", "Probation (months)", { size: "xs", hint: "0 to 24" })}
          {field("noticeDays", "Notice period (days)", { size: "xs", hint: "0 to 180" })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Organisation">
        <FieldGrid>
          {field("company", "Company", {
            kind: "select",
            options: [{ value: "", label: companies.length ? "Select" : "No companies" }, ...companies.map((company) => ({ value: company._id, label: company.name || company.legalName }))],
            size: "l",
          })}
          {field("department", "Department", { kind: "combobox", options: suggestions(departments), maxLength: 80 })}
          {field("designation", "Designation", { kind: "combobox", options: suggestions(designations), maxLength: 80 })}
          {field("manager", "Reporting manager", {
            kind: "select",
            options: [{ value: "", label: "None" }, ...managers.map((manager) => ({ value: manager._id, label: `${nameOf(manager)} (${manager.employeeId})` }))],
            size: "l",
          })}
          {field("workLocation", "Work location", { size: "m" })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Pay" description="Only HR and payroll can see it.">
        {canSetCtc && <FieldGrid>{field("annualCtc", "Offered annual CTC (₹)", { size: "s", hint: "Whole rupees, e.g. 600000. The salary is set later under Payroll > Salaries." })}</FieldGrid>}
      </SectionCard>

      <StillNeeded items={needed} />
    </div>
  );
}
