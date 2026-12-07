import { useState } from "react";
import { Plus } from "lucide-react";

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
import { purposesOf } from "../../../utils/bankRules.js";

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
  optionalHolidaysPerYear: Number.isInteger(company.optionalHolidaysPerYear) ? company.optionalHolidaysPerYear : 2,
  helpRequestAlwaysReview: company.helpRequestAlwaysReview === true,
  darDeadlineTime: company.darDeadlineTime || "11:00",
  performanceCycle: company.performanceCycle || "monthly",
  // [{ key, label, active }]; a new row has no key until saved.
  bankAccountPurposes: purposesOf(company),
  exitClearanceItems: clearanceItemsOf(company),
});

const MAX_PURPOSES = 30;

// Exit clearance checklist (server: employees/services/exitClearanceRules.js).
// The DSC return item is added to every clearance automatically.
const DEFAULT_CLEARANCE_ITEMS = [
  { key: "it", label: "IT: laptop, accounts and access", active: true },
  { key: "finance", label: "Finance: advances, dues and expenses", active: true },
  { key: "admin", label: "Admin: ID card, keys and company assets", active: true },
  { key: "manager", label: "Reporting manager: work handover", active: true },
  { key: "hr", label: "HR: documents and exit interview", active: true },
];
const MAX_CLEARANCE_ITEMS = 20;
const clearanceItemsOf = (company) =>
  (Array.isArray(company.exitClearanceItems) && company.exitClearanceItems.length ? company.exitClearanceItems : DEFAULT_CLEARANCE_ITEMS).map(
    ({ key, label, active }) => ({ key, label, active: active !== false })
  );
const HELP_REVIEW_OPTIONS = [
  { value: "cross-team", label: "Only when the helper is in another team" },
  { value: "always", label: "Always" },
];
const CYCLE_OPTIONS = [
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
];
// DAR deadline the next day, every half hour (a stored other time stays selectable).
const DAR_TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const QUOTA_OPTIONS = Array.from({ length: 31 }, (_, value) => ({ value, label: String(value) }));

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

  // Bank account purposes: rename, disable, add (never removed: accounts
  // keep the purpose they were saved with).
  const setPurpose = (index, change) => {
    setValues((current) => ({
      ...current,
      bankAccountPurposes: current.bankAccountPurposes.map((item, i) => (i === index ? { ...item, ...change } : item)),
    }));
    setErrors((current) => ({ ...current, [`bankAccountPurposes.${index}.label`]: undefined, bankAccountPurposes: undefined }));
  };
  const addPurpose = () =>
    setValues((current) => ({ ...current, bankAccountPurposes: [...current.bankAccountPurposes, { key: "", label: "", active: true }] }));
  const removeNewPurpose = (index) =>
    setValues((current) => ({ ...current, bankAccountPurposes: current.bankAccountPurposes.filter((_, i) => i !== index) }));

  // Exit clearance items: the same rules as purposes.
  const setClearanceItem = (index, change) => {
    setValues((current) => ({
      ...current,
      exitClearanceItems: current.exitClearanceItems.map((item, i) => (i === index ? { ...item, ...change } : item)),
    }));
    setErrors((current) => ({ ...current, [`exitClearanceItems.${index}.label`]: undefined, exitClearanceItems: undefined }));
  };
  const addClearanceItem = () =>
    setValues((current) => ({ ...current, exitClearanceItems: [...current.exitClearanceItems, { key: "", label: "", active: true }] }));
  const removeNewClearanceItem = (index) =>
    setValues((current) => ({ ...current, exitClearanceItems: current.exitClearanceItems.filter((_, i) => i !== index) }));

  const offDays = WEEKDAYS.filter((day) => !values.workingDays.includes(day.value)).map((day) => day.label);

  return (
    <div className="space-y-6">
      <section aria-labelledby="settings-regional" className="card space-y-3 p-6">
        <h3 id="settings-regional" className="cp-heading">
          Regional, working week and description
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
            field={{ name: "financialYearEnd", label: "Financial year end", readOnly: true }}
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
          <FormField
            field={{
              name: "workingDays",
              label: "Working days",
              kind: "chips",
              required: true,
              size: "xl",
              options: WEEKDAYS,
              hint: `${offDays.length ? `Weekly off: ${offDays.join(", ")}.` : "No weekly off."} Alternate-Saturday rules belong to Attendance › Shift policy.`,
            }}
            value={values.workingDays}
            error={errors.workingDays}
            onChange={setField}
          />
          <FormField
            field={{
              name: "optionalHolidaysPerYear",
              label: "Optional holidays per year",
              kind: "select",
              required: true,
              options: QUOTA_OPTIONS,
              hint: "How many optional holidays each employee may choose in a calendar year. 0 turns them off.",
            }}
            value={values.optionalHolidaysPerYear}
            error={errors.optionalHolidaysPerYear}
            onChange={(name, value) => setField(name, Number(value))}
          />
          <FormField
            field={{
              name: "helpRequestAlwaysReview",
              label: "Help requests: manager review",
              kind: "select",
              required: true,
              options: HELP_REVIEW_OPTIONS,
              hint: "When the helper's manager (or HR) must approve a help request after the helper accepts.",
            }}
            value={values.helpRequestAlwaysReview ? "always" : "cross-team"}
            error={errors.helpRequestAlwaysReview}
            onChange={(name, value) => setField(name, value === "always")}
          />
          <FormField
            field={{
              name: "darDeadlineTime",
              label: "DAR deadline (next day, IST)",
              kind: "select",
              required: true,
              options: withCurrent(DAR_TIMES, values.darDeadlineTime),
              hint: "A daily activity report is due by this time on the following day; later submissions are marked late.",
            }}
            value={values.darDeadlineTime}
            error={errors.darDeadlineTime}
            onChange={setField}
          />
          <FormField
            field={{
              name: "performanceCycle",
              label: "Performance review cycle",
              kind: "select",
              required: true,
              options: CYCLE_OPTIONS,
              hint: "How often reviews are opened. Reviews already opened keep their period.",
            }}
            value={values.performanceCycle}
            error={errors.performanceCycle}
            onChange={setField}
          />
          <FormField
            field={{ name: "description", label: "Company description", kind: "textarea", maxLength: 2000, rows: 3 }}
            value={values.description}
            error={errors.description}
            onChange={setField}
          />
        </FieldGrid>
      </section>

      <section aria-labelledby="settings-bank-purposes" className="card space-y-3 p-6">
        <div>
          <h3 id="settings-bank-purposes" className="cp-heading">
            Bank account purposes
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            The choices in 04 Bank accounts. Rename or disable a purpose; a disabled one stays on accounts that already use it.
          </p>
        </div>
        {errors.bankAccountPurposes && (
          <p role="alert" className="text-sm text-red-600">
            {errors.bankAccountPurposes}
          </p>
        )}
        <ul className="space-y-2">
          {values.bankAccountPurposes.map((item, index) => (
            <li key={item.key || `new-${index}`} className="flex flex-wrap items-start gap-3">
              <FormField
                id={`bank-purpose-${index}`}
                field={{ name: "label", label: `Purpose ${index + 1}`, rule: "orgName", size: "l", required: true, maxLength: 40 }}
                value={item.label}
                error={errors[`bankAccountPurposes.${index}.label`]}
                onChange={(name, value) => setPurpose(index, { label: value })}
              />
              <label className="mt-7 inline-flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={item.active} onChange={(event) => setPurpose(index, { active: event.target.checked })} />
                Active
              </label>
              {!item.key && (
                <button type="button" className="btn-secondary mt-6 h-9" onClick={() => removeNewPurpose(index)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {values.bankAccountPurposes.length < MAX_PURPOSES && (
          <button type="button" className="btn-secondary inline-flex h-9 items-center gap-1" onClick={addPurpose}>
            <Plus size={16} aria-hidden="true" />
            Add purpose
          </button>
        )}
      </section>

      <section aria-labelledby="settings-exit-clearance" className="card space-y-3 p-6">
        <div>
          <h3 id="settings-exit-clearance" className="cp-heading">
            Exit clearance checklist
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Items each leaving employee must clear before the exit is recorded. Return of DSC tokens is added automatically.
            Disabling an item leaves clearances already started as they are.
          </p>
        </div>
        {errors.exitClearanceItems && (
          <p role="alert" className="text-sm text-red-600">
            {errors.exitClearanceItems}
          </p>
        )}
        <ul className="space-y-2">
          {values.exitClearanceItems.map((item, index) => (
            <li key={item.key || `new-${index}`} className="flex flex-wrap items-start gap-3">
              <FormField
                id={`clearance-item-${index}`}
                field={{ name: "label", label: `Item ${index + 1}`, size: "xl", required: true, maxLength: 80 }}
                value={item.label}
                error={errors[`exitClearanceItems.${index}.label`]}
                onChange={(name, value) => setClearanceItem(index, { label: value })}
              />
              <label className="mt-7 inline-flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={item.active} onChange={(event) => setClearanceItem(index, { active: event.target.checked })} />
                Active
              </label>
              {!item.key && (
                <button type="button" className="btn-secondary mt-6 h-9" onClick={() => removeNewClearanceItem(index)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {values.exitClearanceItems.length < MAX_CLEARANCE_ITEMS && (
          <button type="button" className="btn-secondary inline-flex h-9 items-center gap-1" onClick={addClearanceItem}>
            <Plus size={16} aria-hidden="true" />
            Add item
          </button>
        )}
      </section>
    </div>
  );
}
