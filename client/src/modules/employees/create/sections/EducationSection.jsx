import { Plus, Trash2 } from "lucide-react";

import FormField, { FieldGrid } from "../../../../components/form/FormField";
import { emptyEducation } from "../formModel";
import { SectionCard, StillNeeded } from "./SectionCard";

// 6 Education & experience (optional).
export default function EducationSection({ form, update, check }) {
  const { education } = form;
  const items = education.items;

  const setItems = (next) => update("education.items", next);
  const setItem = (index, key, value) => setItems(items.map((item, i) => (i === index ? { ...item, [key]: value } : item)));

  const prevField = (name, label, extra = {}) => (
    <FormField
      id={`previous-${name}`}
      field={{ name, label, ...extra }}
      value={education.previous[name]}
      error={check.errors[`education.previous.${name}`]}
      onChange={(_, value) => update(`education.previous.${name}`, value)}
    />
  );

  return (
    <div className="space-y-4">
      <SectionCard
        title="Education"
        aside={
          !education.notApplicable && (
            <button type="button" className="btn-secondary" onClick={() => setItems([...items, emptyEducation()])}>
              <Plus size={16} aria-hidden="true" /> Add qualification
            </button>
          )
        }
      >
        <FormField
          id="education-notApplicable"
          field={{ name: "notApplicable", label: "Not applicable / not collected", kind: "checkbox" }}
          value={education.notApplicable}
          onChange={(_, value) => update("education.notApplicable", Boolean(value))}
        />
        {!education.notApplicable && items.length === 0 && <p className="text-sm text-slate-500">No qualifications added.</p>}
        {!education.notApplicable &&
          items.map((item, index) => (
            <div key={index} className="rounded-lg border border-slate-200 p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-medium text-slate-700">Qualification {index + 1}</p>
                <button
                  type="button"
                  className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"
                  aria-label={`Remove qualification ${index + 1}`}
                  onClick={() => setItems(items.filter((_, i) => i !== index))}
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <FieldGrid>
                {[
                  ["qualification", "Qualification", { required: true, placeholder: "e.g. B.Tech" }],
                  ["specialization", "Specialisation", {}],
                  ["institution", "Institution", { size: "l" }],
                  ["boardOrUniversity", "Board / university", { size: "l" }],
                  ["passingYear", "Year of passing", { kind: "number", size: "xs", min: 1950 }],
                  ["marks", "Marks / grade", { size: "xs" }],
                ].map(([name, label, extra]) => (
                  <FormField
                    key={name}
                    id={`education-${index}-${name}`}
                    field={{ name, label, ...extra }}
                    value={item[name]}
                    error={check.errors[`education.items.${index}.${name}`]}
                    onChange={(_, value) => setItem(index, name, value)}
                  />
                ))}
              </FieldGrid>
            </div>
          ))}
      </SectionCard>

      <SectionCard title="Previous employment">
        <FieldGrid>
          {prevField("companyName", "Last company", { size: "l" })}
          {prevField("designation", "Designation")}
          {prevField("experienceYears", "Total experience (years)", { kind: "number", min: 0, max: 60, step: 0.5, size: "s" })}
        </FieldGrid>
      </SectionCard>

      <StillNeeded check={check} />
    </div>
  );
}
