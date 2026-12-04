import { Users, UserCheck, UserX, CalendarClock, CalendarOff, FileCheck2, FileWarning, Clock, AlertTriangle, ClipboardCheck } from "lucide-react";

// [label, data key, icon, tone, detail page, hover description]
export const adminStats = [
  ["Active", "activeEmployees", Users, "indigo", "/employees?status=active", "Employees currently active or on probation."],
  ["Present", "presentToday", UserCheck, "green", "/attendance?filter=present", "Checked in today."],
  ["Absent", "absentToday", UserX, "red", "/attendance?filter=absent", "No check-in and no approved leave today."],
  ["On leave", "onLeaveToday", CalendarOff, "sky", "/leaves?filter=today", "Approved leave covering today."],
  ["Pending leaves", "pendingLeaves", CalendarClock, "amber", "/leaves?status=Pending", "Requests waiting for HR review."],
  ["DARs in", "darsToday", FileCheck2, "green", "/reports?filter=submitted", "Daily reports submitted today."],
  ["DARs missing", "darsMissing", FileWarning, "red", "/reports?filter=missing", "Active employees who have not submitted today."],
];

export const managerStats = [
  ["Team", "teamSize", Users, "indigo", "/employees", "Active people in your reporting hierarchy."],
  ["Present", "presentToday", UserCheck, "green", "/attendance?filter=present", "Team members checked in today."],
  ["Absent", "absentToday", UserX, "red", "/attendance?filter=absent", "No check-in and no approved leave today."],
  ["On leave", "onLeaveToday", CalendarOff, "sky", "/leaves?filter=today", "Team members on approved leave."],
  ["DARs in", "darsSubmittedToday", FileCheck2, "green", "/reports?filter=submitted", "Reports received today."],
  ["DARs missing", "darsMissingToday", FileWarning, "red", "/reports?filter=missing", "Team members who have not submitted today."],
  ["Pending reviews", "pendingReviews", ClipboardCheck, "amber", "/reports?filter=pending-review", "Report tasks waiting for your review."],
  ["Overdue reviews", "overdueReviews", Clock, "red", "/reports?filter=overdue", "Reviews past their deadline."],
  ["Open blockers", "openBlockers", AlertTriangle, "amber", "/reports?filter=blockers", "Unresolved blockers raised in reports."],
];