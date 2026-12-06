import { Plus, Trash2 } from "lucide-react";

import FormField, { FieldGrid } from "../../../../components/form/FormField";
import { emptyEducation } from "../formModel";
import Field from "./Field";
import { SectionCard, StillNeeded } from "./SectionCard";

// 6 Education & experience (optional).
export default function EducationSection({ form, bind, update, needed }) {
  const { education } = form;
  const items = education.items;

  const setItems = (next) => update("education.items", next);
  const prevField = (name, label, extra = {}) => <Field bind={bind} path={`education.previous.${name}`} label={label} {...extra} />;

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
                  ["qualification", "Qualification", { placeholder: "e.g. B.Tech", maxLength: 100 }],
                  ["specialization", "Specialisation", { maxLength: 100 }],
                  ["institution", "Institution", { size: "l" }],
                  ["boardOrUniversity", "Board / university", { size: "l" }],
                  ["passingYear", "Year of passing", { size: "xs" }],
                  ["marks", "Score (% or CGPA)", { size: "xs" }],
                ].map(([name, label, extra]) => (
                  <Field key={name} bind={bind} path={`education.items.${index}.${name}`} label={label} {...extra} />
                ))}
              </FieldGrid>
            </div>
          ))}
      </SectionCard>

      <SectionCard title="Previous employment">
        <FieldGrid>
          {prevField("companyName", "Last company", { size: "l", maxLength: 120 })}
          {prevField("designation", "Designation", { maxLength: 80 })}
          {prevField("experienceYears", "Total experience (years)", { size: "s", inputMode: "decimal", maxLength: 4 })}
        </FieldGrid>
      </SectionCard>

      <StillNeeded items={needed} />
    </div>
  );
}
