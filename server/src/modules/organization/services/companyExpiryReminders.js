import Company from "../models/Company.js";
import CompanyDocument from "../models/CompanyDocument.js";
import CompanyExpiryReminder from "../models/CompanyExpiryReminder.js";
import CompanyRegistration from "../models/CompanyRegistration.js";
import CompanySignatory from "../models/CompanySignatory.js";
import { EXPIRY_REMINDER_DAYS } from "../utils/companyProfileConstants.js";
import { daysUntil, dueReminderThreshold, formatDisplayDate } from "../utils/companyExpiry.js";
import { todayStr } from "../../../shared/utils/time.js";
import { REGISTRATION_LABELS } from "./companyProfileService.js";
import { notify } from "../../notifications/services/notify.js";
import Permission from "../../users/models/Permission.js";
import Role from "../../users/models/Role.js";
import User from "../../users/models/User.js";
import { hasPermission } from "../../users/services/permissionService.js";
import { logger } from "../../../shared/utils/logger.js";

// Daily expiry reminders (spec §7). Run once a day by
// scripts/runExpiryReminders.js (Render Cron Job, see docs/COMPANY_PROFILE.md).
//
//   collect   DSCs, active registrations and non-rejected documents that
//             expire within the next 30 days
//   plan      pure: which threshold (30/15/7) is due per item, given the
//             reminders already in the ledger
//   record    insert into CompanyExpiryReminder; the unique index means a
//             second run on the same day records (and delivers) nothing
//   deliver   `deliver(reminders)`; default: in-app COMPANY_EXPIRY
//             notifications to every user with organization.company.manage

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

// --------------------------------------------------
// Delivery: in-app notifications to company managers
// --------------------------------------------------

export const MANAGE_PERMISSION = "organization.company.manage";

// Section where each kind of item is fixed.
const SECTION_FOR_ENTITY = { signatory: "signatories", registration: "tax", document: "documents" };

export const reminderLink = (reminder) =>
  `/organization/company/${reminder.company}/${SECTION_FOR_ENTITY[reminder.entity] || "basic"}`;

// Pure: one COMPANY_EXPIRY notification per reminder per recipient.
export const buildExpiryNotifications = (reminders, recipientIds) =>
  reminders.flatMap((reminder) =>
    recipientIds.map((recipient) => ({
      recipientRole: "hr",
      recipient,
      type: "COMPANY_EXPIRY",
      title: reminder.daysLeft <= 7 ? "Expiring soon" : "Expiry reminder",
      message: reminder.message,
      link: reminderLink(reminder),
      company: reminder.company,
      data: {
        companyName: reminder.companyName,
        itemLabel: reminder.label,
        expiryDate: reminder.expiryDate,
        daysLeft: reminder.daysLeft,
      },
    }))
  );

// Active users whose effective permissions include organization.company.manage
// (roles, legacy role, direct grants; denials win).
export const findCompanyManagerIds = async () => {
  const permission = await Permission.findOne({ code: MANAGE_PERMISSION, isActive: { $ne: false } }).select("_id").lean();
  if (!permission) return [];

  const roles = await Role.find({ permissions: permission._id, isActive: { $ne: false } }).select("_id code").lean();
  const candidates = await User.find({
    isActive: { $ne: false },
    $or: [
      { roles: { $in: roles.map((role) => role._id) } },
      { role: { $in: roles.map((role) => role.code) } },
      { directPermissions: permission._id },
    ],
  })
    .select("_id")
    .lean();

  const ids = [];
  for (const candidate of candidates) {
    if (await hasPermission(candidate._id, MANAGE_PERMISSION)) ids.push(candidate._id);
  }
  return ids;
};

export const notifyCompanyManagers = async (reminders) => {
  const recipients = await findCompanyManagerIds();
  if (recipients.length === 0) {
    logger.warn("[expiry reminders] No active user has organization.company.manage; nothing delivered.");
    return 0;
  }
  const notifications = buildExpiryNotifications(reminders, recipients);
  await notify(notifications);
  return notifications.length;
};

export const runExpiryReminders = async ({ today = todayStr(), deliver = notifyCompanyManagers } = {}) => {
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
      const entry = await CompanyExpiryReminder.create({
        company: reminder.company,
        entity: reminder.entity,
        entityId: reminder.entityId,
        expiryDate: reminder.expiryDate,
        threshold: reminder.threshold,
        message: reminder.message,
      });
      recorded.push({ ...reminder, ledgerId: entry._id });
    } catch (error) {
      // Another run recorded it first.
      if (error.code !== 11000) throw error;
    }
  }

  let notifications = 0;
  if (recorded.length) {
    try {
      notifications = await deliver(recorded);
    } catch (error) {
      // Undo the ledger entries so the next run tries again.
      await CompanyExpiryReminder.deleteMany({ _id: { $in: recorded.map((reminder) => reminder.ledgerId) } });
      throw error;
    }
  }
  return { checked: items.length, sent: recorded.length, notifications: notifications || 0 };
};
