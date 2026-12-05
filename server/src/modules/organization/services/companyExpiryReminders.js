import Company from "../models/Company.js";
import CompanyDocument from "../models/CompanyDocument.js";
import CompanyExpiryReminder from "../models/CompanyExpiryReminder.js";
import CompanyRegistration from "../models/CompanyRegistration.js";
import CompanySignatory from "../models/CompanySignatory.js";
import { EXPIRY_REMINDER_DAYS } from "../utils/companyProfileConstants.js";
import { daysUntil, dueReminderThreshold, formatDisplayDate } from "../utils/companyExpiry.js";
import { todayStr } from "../../../shared/utils/time.js";
import { REGISTRATION_LABELS } from "./companyProfileService.js";

// Daily expiry reminders (spec §7). NOT scheduled yet: call
// runExpiryReminders() once a day (see the step 4 notes for options).
//
//   collect   DSCs, active registrations and non-rejected documents that
//             expire within the next 30 days
//   plan      pure: which threshold (30/15/7) is due per item, given the
//             reminders already in the ledger
//   record    insert into CompanyExpiryReminder; the unique index means a
//             second run on the same day records (and delivers) nothing
//   deliver   `deliver(reminders)`; the default only logs a summary

const addDays = (date, days) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

const reminderKey = (item) => `${item.entity}:${item.entityId}:${item.expiryDate}`;

// Pure. items: [{ company, companyName, entity, entityId, label, expiryDate }]
// sent: Map(reminderKey -> [thresholds already sent])
export const planReminders = (items, sent, today, thresholds = EXPIRY_REMINDER_DAYS) => {
  const reminders = [];
  for (const item of items) {
    const daysLeft = daysUntil(item.expiryDate, today);
    const threshold = dueReminderThreshold(daysLeft, sent.get(reminderKey(item)) || [], thresholds);
    if (threshold === null) continue;
    reminders.push({
      ...item,
      threshold,
      daysLeft,
      message: `${item.companyName}: ${item.label} expires ${
        daysLeft === 0 ? "today" : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`
      } (${formatDisplayDate(item.expiryDate)}).`,
    });
  }
  return reminders;
};

export const collectExpiringItems = async (today, horizonDays = Math.max(...EXPIRY_REMINDER_DAYS)) => {
  const range = { $gte: today, $lte: addDays(today, horizonDays) };

  const [signatories, registrations, documents] = await Promise.all([
    CompanySignatory.find({ dscValidTill: range }).select("company name dscValidTill").lean(),
    CompanyRegistration.find({ validTill: range, status: "active" }).select("company type number validTill").lean(),
    CompanyDocument.find({ expiresOn: range, status: { $ne: "rejected" } })
      .select("company category expiresOn file.originalName")
      .lean(),
  ]);

  const companyIds = [...new Set([...signatories, ...registrations, ...documents].map((item) => String(item.company)))];
  const companies = await Company.find({ _id: { $in: companyIds }, isActive: { $ne: false } }).select("name").lean();
  const names = new Map(companies.map((company) => [String(company._id), company.name]));

  const items = [
    ...signatories.map((s) => ({
      company: s.company,
      entity: "signatory",
      entityId: s._id,
      label: `DSC of ${s.name}`,
      expiryDate: s.dscValidTill,
    })),
    ...registrations.map((r) => ({
      company: r.company,
      entity: "registration",
      entityId: r._id,
      label: `${REGISTRATION_LABELS[r.type] || "Registration"} ${r.number}`,
      expiryDate: r.validTill,
    })),
    ...documents.map((d) => ({
      company: d.company,
      entity: "document",
      entityId: d._id,
      label: d.file?.originalName || "A document",
      expiryDate: d.expiresOn,
    })),
  ];

  // Inactive companies get no reminders.
  return items
    .filter((item) => names.has(String(item.company)))
    .map((item) => ({ ...item, companyName: names.get(String(item.company)) }));
};

const defaultDeliver = async (reminders) => {
  for (const reminder of reminders) console.info(`[expiry reminder] ${reminder.message}`);
};

export const runExpiryReminders = async ({ today = todayStr(), deliver = defaultDeliver } = {}) => {
  const items = await collectExpiringItems(today);
  if (items.length === 0) return { checked: 0, sent: 0 };

  const ledger = await CompanyExpiryReminder.find({
    entityId: { $in: items.map((item) => item.entityId) },
  })
    .select("entity entityId expiryDate threshold")
    .lean();

  const sent = new Map();
  for (const entry of ledger) {
    const key = reminderKey(entry);
    sent.set(key, [...(sent.get(key) || []), entry.threshold]);
  }

  const planned = planReminders(items, sent, today);
  const recorded = [];

  for (const reminder of planned) {
    try {
      await CompanyExpiryReminder.create({
        company: reminder.company,
        entity: reminder.entity,
        entityId: reminder.entityId,
        expiryDate: reminder.expiryDate,
        threshold: reminder.threshold,
        message: reminder.message,
      });
      recorded.push(reminder);
    } catch (error) {
      // Another run recorded it first.
      if (error.code !== 11000) throw error;
    }
  }

  if (recorded.length) await deliver(recorded);
  return { checked: items.length, sent: recorded.length };
};
