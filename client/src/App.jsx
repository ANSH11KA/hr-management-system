
import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";

import AuthProvider from "./context/AuthProvider";
import ProtectedRoute from "./components/ProtectedRoute";
import Layout from "./components/Layout";

import Login from "./pages/Login";
import SetPassword from "./pages/SetPassword";
import ForgotPassword from "./pages/ForgotPassword";
import ChangePassword from "./pages/ChangePassword";
import Dashboard from "./pages/Dashboard";
import Employees from "./pages/Employees";
import Attendance from "./pages/Attendance";
import AttendanceReport from "./pages/AttendanceReport";
import Reports from "./pages/Reports";
import Leaves from "./pages/Leaves";
import LeaveBalances from "./pages/LeaveBalances";
import LeaveReport from "./pages/LeaveReport";
import LeavePolicyAdmin from "./pages/LeavePolicyAdmin";
import Holidays from "./pages/Holidays";
import Shifts from "./pages/Shifts";
import Profile from "./pages/Profile";
import Tasks from "./pages/Tasks";
import EmployeePolicies from "./pages/EmployeePolicies";
import Payroll from "./modules/payroll/PayrollPage";
import MyPayroll from "./pages/MyPayroll";
import MyPayslips from "./modules/payroll/MyPayslipsPage";
import RolesPage from "./modules/access/RolesPage";
import UserAccessPage from "./modules/access/UserAccessPage";
import AccessAuditPage from "./modules/access/AccessAuditPage";
import Announcements from "./pages/Announcements";
import MyAnnouncements from "./pages/MyAnnouncements";
import Awards from "./pages/Awards";
import Celebrations from "./pages/Celebrations";
import Policies from "./pages/Policies";
import ManagerPerformance from "./pages/ManagerPerformance";
import EmployeePerformance from "./pages/EmployeePerformance";
import HRPerformance from "./pages/HRPerformance";
import Performance from "./pages/Performance";
import CompanyList from "./modules/organization/pages/CompanyList";
import CompanyProfile from "./modules/organization/pages/CompanyProfile";
import MyDscs from "./modules/organization/pages/MyDscs";
import BusinessUnits from "./modules/organization/pages/BusinessUnits";
import Departments from "./modules/organization/pages/Departments";
import JobLevels from "./modules/organization/pages/JobLevels";
import Designations from "./modules/organization/pages/Designations";
import Locations from "./modules/organization/pages/Locations";
import EmployeeTransfers from "./modules/organization/pages/EmployeeTransfers";
import CreateEmployeePage from "./modules/employees/create/CreateEmployeePage";

// Dev-only preview of the shared form components; not in production builds.
const FormUiKit = import.meta.env.DEV
  ? lazy(() => import("./modules/organization/pages/FormUiKit"))
  : null;

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Login Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/manager-login" element={<Login />} />
          {/* Public: new employees set their password from an invite link */}
          <Route path="/set-password/:token" element={<SetPassword />} />
          {/* Public: a 6-digit code by email, then a new password */}
          <Route path="/forgot-password" element={<ForgotPassword />} />

          {/* Protected Routes */}
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/attendance" element={<Attendance />} />
              <Route element={<ProtectedRoute permissions={["attendance.org.read", "attendance.team.read"]} />}>
                <Route path="/attendance/report" element={<AttendanceReport />} />
              </Route>
              <Route element={<ProtectedRoute permissions={["leave.org.read", "leave.team.read"]} />}>
                <Route path="/leave-report" element={<LeaveReport />} />
              </Route>
              <Route path="/reports" element={<Reports />} />
              <Route path="/leaves" element={<Leaves />} />
              <Route path="/leave-balances" element={<LeaveBalances />} />
              <Route path="/holidays" element={<Holidays />} />
              <Route path="/tasks" element={<Tasks />} />
              <Route path="/profile" element={<Profile />} />
              {/* Celebrations: everyone signed in */}
              <Route path="/celebrations" element={<Celebrations />} />
              <Route path="/change-password" element={<ChangePassword />} />
              <Route element={<ProtectedRoute permission="dsc.own.manage" />}>
                <Route path="/my-dscs" element={<MyDscs />} />
              </Route>
              <Route element={<ProtectedRoute permissions={["performance.own.read", "performance.team.read", "performance.hr.manage", "performance.review.finalise"]} />}>
                <Route path="/performance" element={<Performance />} />
              </Route>
              {/* Earlier single ratings, read-only (HR's monthly rating remains) */}
              {/* Payroll: payroll.manage / payroll.approve / salary.read / salary.manage (nobody by default); own salary for everyone with payroll.own.read */}
              {/* Access control: roles (role.read to see, role.manage to change) */}
              <Route element={<ProtectedRoute permission="role.read" />}>
                <Route path="/access/roles" element={<RolesPage />} />
                <Route path="/access/audit" element={<AccessAuditPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="user.access.manage" />}>
                <Route path="/access/users" element={<UserAccessPage />} />
              </Route>
              <Route element={<ProtectedRoute permissions={["salary.read", "salary.manage", "payroll.manage", "payroll.approve"]} />}>
                <Route path="/payroll" element={<Payroll />} />
              </Route>
              <Route element={<ProtectedRoute permission="payroll.own.read" />}>
                <Route path="/my-payroll" element={<MyPayroll />} />
              </Route>
              <Route element={<ProtectedRoute permission="payslip.own.read" />}>
                <Route path="/my-payslips" element={<MyPayslips />} />
              </Route>
              {/* Announcements: HR manages (announcement.manage); everyone reads theirs */}
              <Route element={<ProtectedRoute permission="announcement.manage" />}>
                <Route path="/announcements" element={<Announcements />} />
              </Route>
              <Route element={<ProtectedRoute permission="announcement.read" />}>
                <Route path="/my-announcements" element={<MyAnnouncements />} />
              </Route>
              {/* Awards: give, change, withdraw (award.manage); everyone sees them on the dashboard */}
              <Route element={<ProtectedRoute permission="award.manage" />}>
                <Route path="/awards" element={<Awards />} />
              </Route>
              {/* Policies: HR manages (policy.manage); everyone reads the ones meant for them (policy.read) */}
              <Route element={<ProtectedRoute permission="policy.manage" />}>
                <Route path="/policies" element={<Policies />} />
              </Route>
              <Route element={<ProtectedRoute permission="policy.read" />}>
                <Route path="/company-policies" element={<EmployeePolicies />} />
              </Route>
              <Route element={<ProtectedRoute permission="performance.hr.manage" />}>
                <Route path="/hr-performance" element={<HRPerformance />} />
              </Route>
              <Route element={<ProtectedRoute permission="performance.own.read" />}>
                <Route path="/my-performance" element={<EmployeePerformance />} />
              </Route>
              <Route element={<ProtectedRoute permission="performance.team.read" />}>
                <Route path="/manager-performance" element={<ManagerPerformance />} />
              </Route>

              {/* Organisation administration: each page by the permission
                  that manages it (the server checks the same codes). */}
              <Route element={<ProtectedRoute permissions={["employee.create", "employee.update", "employee.deactivate"]} />}>
                <Route path="/employees" element={<Employees />} />
              </Route>
              <Route element={<ProtectedRoute permission="employee.create" />}>
                <Route path="/employees/new" element={<CreateEmployeePage />} />
              </Route>
              <Route element={<ProtectedRoute permission="shift.manage" />}>
                <Route path="/shifts" element={<Shifts />} />
              </Route>
              <Route element={<ProtectedRoute permission="leave.policy.manage" />}>
                <Route path="/leave-policy" element={<LeavePolicyAdmin />} />
              </Route>
              <Route element={<ProtectedRoute permissions={["organization.company.manage", "organization.company.approve"]} />}>
                <Route
                  path="/organization/company"
                  element={<CompanyList />}
                />
                <Route
                  path="/organization/company/:companyId"
                  element={<CompanyProfile />}
                />
                <Route
                  path="/organization/company/:companyId/:section"
                  element={<CompanyProfile />}
                />
                {FormUiKit && (
                  <Route
                    path="/organization/ui-kit"
                    element={
                      <Suspense fallback={null}>
                        <FormUiKit />
                      </Suspense>
                    }
                  />
                )}
              </Route>
              <Route element={<ProtectedRoute permission="organization.business_unit.manage" />}>
                <Route
                  path="/organization/business-units"
                  element={<BusinessUnits />}
                />
              </Route>
              <Route element={<ProtectedRoute permission="organization.department.manage" />}>
                <Route path="/organization/departments" element={<Departments />} />
              </Route>
              <Route element={<ProtectedRoute permission="organization.job_level.manage" />}>
                <Route path="/organization/job-levels" element={<JobLevels />} />
              </Route>
              <Route element={<ProtectedRoute permission="organization.designation.manage" />}>
                <Route path="/organization/designations" element={<Designations />} />
              </Route>
              <Route element={<ProtectedRoute permission="organization.location.manage" />}>
                <Route path="/organization/locations" element={<Locations />} />
              </Route>
              <Route element={<ProtectedRoute permission="organization.transfer.manage" />}>
                <Route path="/organization/transfers" element={<EmployeeTransfers />} />
              </Route>
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
