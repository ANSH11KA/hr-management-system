
import mongoose from "mongoose";
import { CATEGORY_KEYS, categoryOf } from "../services/notificationCategories.js";

// Types:
//   LATE_ARRIVAL    shared by all HR users (recipient null); employee and
//                   attendance details are required
//   COMPANY_EXPIRY  Company Profile expiry reminder, one per recipient user,
//                   with a link to the section to fix it
//   COMP_OFF_MISMATCH  a day credited with comp-off was corrected and is now
//                   worth less than credited (HR inbox; the credit is not
//                   debited automatically). One per day and new worth.
//   LEAVE_*         leave request events (leave/services/leaveNotifications.js):
//                   to the applicant or the approver (recipientRole "user"),
//                   or to every HR user when the applicant has no manager
//
// recipientRole "hr": the HR inbox (recipient null = every HR user).
// recipientRole "user": only `recipient`, whatever their role.
// DSC custody (companyDscService): to the employee and to HR.
export const DSC_NOTIFICATION_TYPES = Object.freeze([
  "DSC_ISSUED",
  "DSC_ISSUE_ACCEPTED",
  "DSC_ISSUE_DECLINED",
  "DSC_ISSUE_CANCELLED",
  "DSC_RETURN_REQUESTED",
  "DSC_RETURN_ACCEPTED",
]);

export const LEAVE_NOTIFICATION_TYPES = Object.freeze(["LEAVE_SUBMITTED", "LEAVE_STAGE_APPROVED", "LEAVE_APPROVED", "LEAVE_REJECTED", "LEAVE_CANCELLED"]);

// Tasks (tasks/services/taskNotifications.js): to the people on the task,
// never to whoever did it.
export const TASK_NOTIFICATION_TYPES = Object.freeze([
  "TASK_ASSIGNED",
  "TASK_STATUS_CHANGED",
  "TASK_COMMENTED",
  "TASK_REOPENED",
  "TASK_HELPER_ADDED",
  // Reminder jobs (notifications/jobs/reminderJobs.js)
  "TASK_DUE_SOON",
  "TASK_OVERDUE",
]);

// Team help requests (tasks/services/helpRequestNotifications.js).
export const HELP_NOTIFICATION_TYPES = Object.freeze([
  "HELP_REQUESTED",
  "HELP_ACCEPTED",
  "HELP_DECLINED",
  "HELP_REVIEW_NEEDED",
  "HELP_APPROVED",
  "HELP_REJECTED",
  "HELP_PROGRESS",
  "HELP_COMPLETED",
  "HELP_CANCELLED",
  "HELP_REVOKED",
]);

// Daily activity reports (daily-reports/services/darNotifications.js).
export const DAR_NOTIFICATION_TYPES = Object.freeze([
  "DAR_SUBMITTED",
  "DAR_RESUBMITTED",
  "DAR_APPROVED",
  "DAR_REJECTED",
  "DAR_REVISION_REQUESTED",
  // Reminder jobs (notifications/jobs/reminderJobs.js)
  "DAR_REMINDER_DUE",
  "DAR_REMINDER_MISSING",
]);

// Performance reviews (performance/services/performanceNotifications.js).
export const PERFORMANCE_NOTIFICATION_TYPES = Object.freeze([
  "PERF_REVIEW_OPENED",
  "PERF_SELF_SUBMITTED",
  "PERF_EVALUATED",
  "PERF_RETURNED",
  "PERF_COMPLETED",
  "PERF_CANCELLED",
  "PERF_FINALISE_NEEDED",
]);

// Policies (policies/services/policyAcknowledgements.js) and the reminder
// for policies not yet acknowledged.
export const POLICY_NOTIFICATION_TYPES = Object.freeze(["POLICY_PUBLISHED", "POLICY_NEW_VERSION", "POLICY_ACK_REMINDER"]);

// Important announcements (announcements/services/announcementService.js).
export const ANNOUNCEMENT_NOTIFICATION_TYPES = Object.freeze(["ANNOUNCEMENT_IMPORTANT"]);

// Payroll runs (to payroll.manage / payroll.approve holders) and payslips
// (to each employee; the email has no amounts or attachments).
export const PAYROLL_NOTIFICATION_TYPES = Object.freeze(["PAYROLL_REVIEW", "PAYROLL_RETURNED", "PAYROLL_APPROVED", "PAYROLL_PROCESSED"]);
export const PAYSLIP_NOTIFICATION_TYPES = Object.freeze(["PAYSLIP_AVAILABLE"]);
// Sensitive permissions granted, denied or removed (to the other holders
// of user.access.manage).
export const ACCESS_NOTIFICATION_TYPES = Object.freeze(["ACCESS_SENSITIVE_CHANGE"]);
// An award given to the employee (celebrations/services/awardService.js).
export const AWARD_NOTIFICATION_TYPES = Object.freeze(["AWARD_GIVEN"]);
// Birthday wishes and anniversary congratulations from a colleague.
export const CELEBRATION_NOTIFICATION_TYPES = Object.freeze(["CELEBRATION_WISH"]);
// An employee changed their own emergency contacts (to HR; names the
// employee only, never the contacts).
export const EMPLOYEE_NOTIFICATION_TYPES = Object.freeze(["EMPLOYEE_CONTACTS_UPDATED"]);

const isLateArrival = function () {
  return this.type === "LATE_ARRIVAL";
};

const notificationSchema = new mongoose.Schema(
  {
    // A specific user, or null for every HR user.
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    // In-app path to open, e.g. /organization/company/<id>/signatories.
    link: {
      type: String,
      default: "",
    },

    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      default: null,
    },

    recipientRole: {
      type: String,
      enum: ["hr", "user"],
      required: true,
      default: "hr",
      index: true,
    },

    type: {
      type: String,
      enum: ["LATE_ARRIVAL", "COMPANY_EXPIRY", "COMP_OFF_MISMATCH", ...LEAVE_NOTIFICATION_TYPES, ...DSC_NOTIFICATION_TYPES, ...TASK_NOTIFICATION_TYPES, ...HELP_NOTIFICATION_TYPES, ...DAR_NOTIFICATION_TYPES, ...PERFORMANCE_NOTIFICATION_TYPES, ...POLICY_NOTIFICATION_TYPES, ...ANNOUNCEMENT_NOTIFICATION_TYPES, ...PAYROLL_NOTIFICATION_TYPES, ...PAYSLIP_NOTIFICATION_TYPES, ...ACCESS_NOTIFICATION_TYPES, ...AWARD_NOTIFICATION_TYPES, ...CELEBRATION_NOTIFICATION_TYPES, ...EMPLOYEE_NOTIFICATION_TYPES],
      required: true,
      index: true,
    },

    // Preference category (services/notificationCategories.js); set from the
    // type when not given. Older records have none: categoryOf(type).
    category: {
      type: String,
      enum: CATEGORY_KEYS,
      index: true,
    },

    performanceReview: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PerformanceCycleReview",
      default: null,
    },

    dailyReport: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DailyReport",
      default: null,
    },

    helpRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TeamHelpRequest",
      default: null,
    },

    taskAssignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TaskAssignment",
      default: null,
    },

    leaveRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LeaveRequest",
      default: null,
    },

    // Reminder jobs: one notification per recipient and key (e.g. one DAR
    // reminder per day), so running a job again sends nothing new.
    dedupeKey: { type: String, default: undefined },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    message: {
      type: String,
      required: true,
      trim: true,
    },

    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: isLateArrival,
      index: true,
    },

    attendance: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Attendance",
      required: isLateArrival,
      index: true,
    },

    data: {
      employeeName: {
        type: String,
        default: "",
      },
      employeeCode: {
        type: String,
        default: "",
      },
      department: {
        type: String,
        default: "",
      },
      attendanceDate: {
        type: String,
        required: isLateArrival,
      },
      checkInAt: {
        type: Date,
        required: isLateArrival,
      },
      monthlyLateCount: {
        type: Number,
        required: isLateArrival,
        min: 1,
      },
      allowedLates: {
        type: Number,
        default: 2,
      },
      exceededAllowance: {
        type: Boolean,
        default: false,
      },

      // COMP_OFF_MISMATCH.
      compOffWorth: { type: Number, default: null },
      compOffCredited: { type: Number, default: null },

      // LEAVE_*.
      leaveType: { type: String, default: "" },
      startDate: { type: String, default: "" },
      endDate: { type: String, default: "" },

      // COMPANY_EXPIRY.
      companyName: { type: String, default: "" },
      itemLabel: { type: String, default: "" },
      expiryDate: { type: String, default: "" },
      daysLeft: { type: Number, default: null },
    },

    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },

    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.pre("validate", function () {
  if (!this.category) this.category = categoryOf(this.type);
});

// Prevent duplicate HR notifications for the same late attendance.
// Partial, so other types (no attendance) are not treated as duplicates.
// It replaces the older full index "unique_late_arrival_notification",
// which ensureNotificationIndexes() drops (run by
// scripts/runExpiryReminders.js).
export const LEGACY_LATE_ARRIVAL_INDEX = "unique_late_arrival_notification";

notificationSchema.index(
  {
    recipientRole: 1,
    type: 1,
    attendance: 1,
  },
  {
    unique: true,
    partialFilterExpression: { type: "LATE_ARRIVAL" },
    name: "unique_late_arrival_notification_v2",
  }
);

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 }, { name: "notification_inbox" });

// One comp-off mismatch notification per day and new worth.
notificationSchema.index(
  { type: 1, attendance: 1, "data.compOffWorth": 1 },
  { unique: true, partialFilterExpression: { type: "COMP_OFF_MISMATCH" }, name: "unique_comp_off_mismatch" }
);

notificationSchema.index({ recipient: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } }, name: "one_per_dedupe_key" });

const Notification = mongoose.models.Notification || mongoose.model("Notification", notificationSchema);

// Drops the old non-partial unique index if it is still there. It would
// reject a second COMPANY_EXPIRY notification (same role, type, no
// attendance). Safe to run repeatedly.
export const ensureNotificationIndexes = async () => {
  const indexes = await Notification.collection.indexes().catch((error) => {
    if (error.codeName === "NamespaceNotFound") return [];
    throw error;
  });
  if (indexes.some((index) => index.name === LEGACY_LATE_ARRIVAL_INDEX)) {
    await Notification.collection.dropIndex(LEGACY_LATE_ARRIVAL_INDEX);
  }
  await Notification.createIndexes();
};

export default Notification;
