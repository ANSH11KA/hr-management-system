import { Users, UserCheck, UserX, CalendarClock, CalendarOff, FileCheck2, FileWarning, Clock, AlertTriangle, ClipboardCheck } from "lucide-react";

export const adminStats = [
  ["Active Employees", "activeEmployees", Users, "indigo", "/employees?status=active"],
  ["Present Today", "presentToday", UserCheck, "green", "/attendance?filter=present"],
  ["Absent Today", "absentToday", UserX, "red", "/attendance?filter=absent"],
  ["On Leave Today", "onLeaveToday", CalendarOff, "sky", "/leaves?filter=today"],
  ["Pending Leaves", "pendingLeaves", CalendarClock, "amber", "/leaves?status=Pending"],
  ["DARs Submitted", "darsToday", FileCheck2, "green", "/reports?filter=submitted"],
  ["DARs Missing", "darsMissing", FileWarning, "red", "/reports?filter=missing"],
];
export const managerStats = [
  ["Team Members", "teamSize", Users, "indigo", "/employees"],
  ["Present Today", "presentToday", UserCheck, "green", "/attendance?filter=present"],
  ["Absent Today", "absentToday", UserX, "red", "/attendance?filter=absent"],
  ["On Leave Today", "onLeaveToday", CalendarOff, "sky", "/leaves?filter=today"],
  ["DARs Submitted", "darsSubmittedToday", FileCheck2, "green", "/reports?filter=submitted"],
  ["DARs Missing", "darsMissingToday", FileWarning, "red", "/reports?filter=missing"],
  ["Pending Reviews", "pendingReviews", ClipboardCheck, "amber", "/reports?filter=pending-review"],
  ["Overdue Reviews", "overdueReviews", Clock, "red", "/reports?filter=overdue"],
  ["Open Blockers", "openBlockers", AlertTriangle, "amber", "/reports?filter=blockers"],
];