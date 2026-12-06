import { useEffect, useState } from "react";

import FormField, { FieldGrid } from "../../../../components/form/FormField";
import { listCompanies } from "../../../organization/services/organizationService";
import { listDepartments } from "../../../organization/services/departmentService";
import { listDesignations } from "../../../organization/services/designationService";
import { listManagers } from "../employeeCreateService";
import { EMPLOYMENT_TYPES } from "../formModel";
import { SectionCard, StillNeeded } from "./SectionCard";

const nameOf = (employee) =>
  [employee.personal?.firstName, employee.personal?.lastName].filter(Boolean).join(" ") || employee.user?.name || employee.employeeId;

// 4 Job & employment. Department and designation are free text with the
// company's records as suggestions (the employee record keeps names).
export default function JobSection({ form, update, check }) {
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
    <FormField
      id={`job-${name}`}
      field={{ name, label, ...extra }}
      value={job[name]}
      error={check.errors[`job.${name}`]}
      onChange={(_, value) => {
        update(`job.${name}`, value);
        if (name === "manager") {
          const chosen = managers.find((manager) => manager._id === value);
          update("job.managerName", chosen ? nameOf(chosen) : "");
        }
      }}
    />
  );

  const suggestions = (items) => [...new Set(items.map((item) => item.name).filter(Boolean))].map((name) => ({ value: name, label: name }));

  return (
    <div className="space-y-4">
      <SectionCard title="Employment">
        <FieldGrid>
          {field("employeeId", "Employee ID", { required: true, size: "s", mono: true, autoComplete: "off" })}
          {field("joiningDate", "Date of joining", { kind: "date", required: true })}
          {field("employmentType", "Employment type", { kind: "select", required: true, options: EMPLOYMENT_TYPES, size: "s" })}
          {field("probationMonths", "Probation (months)", { kind: "number", min: 0, max: 24, size: "xs" })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Organisation">
        <FieldGrid>
          {field("company", "Company", {
            kind: "select",
            options: [{ value: "", label: companies.length ? "Select" : "No companies" }, ...companies.map((company) => ({ value: company._id, label: company.name || company.legalName }))],
            size: "l",
          })}
          {field("department", "Department", { kind: "combobox", required: true, options: suggestions(departments) })}
          {field("designation", "Designation", { kind: "combobox", options: suggestions(designations) })}
          {field("manager", "Reporting manager", {
            kind: "select",
            options: [{ value: "", label: "None" }, ...managers.map((manager) => ({ value: manager._id, label: `${nameOf(manager)} (${manager.employeeId})` }))],
            size: "l",
          })}
          {field("workLocation", "Work location", { size: "m" })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Pay" description="Monthly gross. Only HR and payroll can see it.">
        <FieldGrid>{field("salary", "Monthly salary (₹)", { kind: "number", min: 0, size: "s" })}</FieldGrid>
      </SectionCard>

      <StillNeeded check={check} />
    </div>
  );
}
