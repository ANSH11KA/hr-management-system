import mongoose from "mongoose";

// Ledger of expiry reminders already sent (spec §7: 30, 15 and 7 days
// before a DSC, licence/registration or document expires). The unique index
// makes the daily job safe to run twice. Keyed on the expiry date, so a
// renewal (new date) starts a fresh set of reminders.
const companyExpiryReminderSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    entity: { type: String, enum: ["signatory", "registration", "document"], required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // YYYY-MM-DD.
    expiryDate: { type: String, required: true },
    threshold: { type: Number, required: true },
    message: { type: String, default: "" },
    sentAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

companyExpiryReminderSchema.index(
  { entity: 1, entityId: 1, expiryDate: 1, threshold: 1 },
  { unique: true, name: "unique_expiry_reminder" }
);

const CompanyExpiryReminder =
  mongoose.models.CompanyExpiryReminder || mongoose.model("CompanyExpiryReminder", companyExpiryReminderSchema);

export default CompanyExpiryReminder;
