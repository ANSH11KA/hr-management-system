import { useState } from "react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import useSectionBridge from "../../../hooks/useSectionBridge";
import { saveSettingsSection, serverFieldErrors } from "../../../services/companyProfileService";
import {
  COUNTRIES,
  CURRENCIES,
  DATE_FORMATS,
  LANGUAGES,
  MONTHS,
  TIME_ZONES,
  WEEKDAYS,
  labelOf,
} from "../../../config/companyOptions";

// 09 Settings (spec §4/09). workingDays uses the existing format:
// JavaScript weekday numbers, 0 = Sunday … 6 = Saturday.

const isIndia = (country) => /^(india|in|ind)$/i.test(String(country || "").trim());
const endMonth = (start) => ((Number(start) + 10) % 12) + 1;

// Keep a stored value selectable even when it is not in the short list.
const withCurrent = (list, current) => (current && !list.includes(current) ? [current, ...list] : list);

const fromCompany = (company) => ({
  country: company.country || "India",
  currency: company.currency || "INR",
  timezone: company.timezone || "Asia/Kolkata",
  financialYearStartMonth: company.financialYearStartMonth || 4,
  dateFormat: company.dateFormat || "DD/MM/YYYY",
  language: company.language || "en",
  workingDays: Array.isArray(company.workingDays) ? [...company.workingDays].map(Number) : [1, 2, 3, 4, 5, 6],
  description: company.description || "",
});

const sameDays = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

export default function SettingsSection({ company, setDirty, registerActions }) {
  const [baseline, setBaseline] = useState(() => fromCompany(company));
  const [values, setValues] = useState(baseline);
  const [errors, setErrors] = useState({});

  const dirty =
    JSON.stringify({ ...values, workingDays: null }) !== JSON.stringify({ ...baseline, workingDays: null }) ||
    !sameDays(values.workingDays, baseline.workingDays);

  const indian = isIndia(values.country);
  const fyStart = indian ? 4 : Number(values.financialYearStartMonth);

  const setField = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const save = async () => {
    if (values.workingDays.length === 0) {
      setErrors({ workingDays: "Select at least one working day." });
      throw new Error("Select at least one working day.");
    }
    try {
      const updated = await saveSettingsSection(company._id, {
        ...values,
        financialYearStartMonth: fyStart,
        workingDays: values.workingDays.map(Number),
      });
      const next = fromCompany(updated);
      setBaseline(next);
      setValues(next);
      setErrors({});
      return updated;
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) setErrors(fields);
      throw error;
    }
  };

  const cancel = () => {
    setValues(baseline);
    setErrors({});
  };

  useSectionBridge({ dirty, save, cancel, setDirty, registerActions });

  const offDays = WEEKDAYS.filter((day) => !values.workingDays.includes(day.value)).map((day) => day.label);

  return (
    <div className="space-y-6">
      <section aria-labelledby="settings-regional" className="card space-y-5 p-6">
        <h3 id="settings-regional" className="text-base font-semibold text-slate-900">
          Regional
        </h3>
        <FieldGrid>
          <FormField
            field={{ name: "country", label: "Country", kind: "select", required: true, options: withCurrent(COUNTRIES, values.country) }}
            value={values.country}
            error={errors.country}
            onChange={setField}
          />
          <FormField
            field={{ name: "currency", label: "Currency", kind: "select", required: true, options: withCurrent(CURRENCIES, values.currency) }}
            value={values.currency}
            error={errors.currency}
            onChange={setField}
          />
          <FormField
            field={{ name: "timezone", label: "Time zone", kind: "select", required: true, options: withCurrent(TIME_ZONES, values.timezone) }}
            value={values.timezone}
            error={errors.timezone}
            onChange={setField}
          />
          <FormField
            field={{
              name: "financialYearStartMonth",
              label: "Financial year start",
              kind: "select",
              required: true,
              readOnly: indian,
              options: MONTHS,
              hint: indian ? "Fixed to April for Indian entities." : undefined,
            }}
            value={fyStart}
            error={errors.financialYearStartMonth}
            onChange={(name, value) => setField(name, Number(value))}
          />
          <FormField
            field={{ name: "financialYearEnd", label: "Financial year end", readOnly: true, hint: "Calculated from the start month." }}
            value={labelOf(MONTHS, endMonth(fyStart))}
            onChange={() => {}}
          />
          <FormField
            field={{ name: "dateFormat", label: "Date format", kind: "select", required: true, options: DATE_FORMATS }}
            value={values.dateFormat}
            error={errors.dateFormat}
            onChange={setField}
          />
          <FormField
            field={{ name: "language", label: "Language", kind: "select", required: true, options: LANGUAGES }}
            value={values.language}
            error={errors.language}
            onChange={setField}
          />
        </FieldGrid>
      </section>

      <section aria-labelledby="settings-week" className="card space-y-5 p-6">
        <h3 id="settings-week" className="text-base font-semibold text-slate-900">
          Working week
        </h3>
        <FieldGrid>
          <FormField
            field={{
              name: "workingDays",
              label: "Working days",
              kind: "chips",
              required: true,
              fullWidth: true,
              options: WEEKDAYS,
              hint: `${offDays.length ? `Weekly off: ${offDays.join(", ")}.` : "No weekly off."} Alternate-Saturday rules belong to Attendance › Shift policy.`,
            }}
            value={values.workingDays}
            error={errors.workingDays}
            onChange={setField}
          />
        </FieldGrid>
      </section>

      <section aria-labelledby="settings-about" className="card space-y-5 p-6">
        <h3 id="settings-about" className="text-base font-semibold text-slate-900">
          About the company
        </h3>
        <FieldGrid>
          <FormField
            field={{ name: "description", label: "Company description", kind: "textarea", fullWidth: true, maxLength: 2000, rows: 5 }}
            value={values.description}
            error={errors.description}
            onChange={setField}
          />
        </FieldGrid>
      </section>
    </div>
  );
}
