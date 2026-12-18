import { lazy, Suspense, useEffect } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { homeFor, useAuth, type Role } from "@/lib/auth";
import { Spinner } from "@/components/ui";
import PublicLayout from "@/layouts/PublicLayout";
import PortalLayout from "@/layouts/PortalLayout";

const Landing = lazy(() => import("@/pages/public/Landing"));
const Login = lazy(() => import("@/pages/public/Login"));
const Register = lazy(() => import("@/pages/public/Register"));
const ForgotPassword = lazy(() => import("@/pages/public/ForgotPassword"));
const Verify = lazy(() => import("@/pages/public/Verify"));
const PublicScholarships = lazy(() => import("@/pages/public/PublicScholarships"));
const Policies = lazy(() => import("@/pages/public/Policies"));
const NotFound = lazy(() => import("@/pages/public/NotFound"));
const ChangePassword = lazy(() => import("@/pages/ChangePassword"));

const StudentHome = lazy(() => import("@/pages/student/Overview"));
const Wizard = lazy(() => import("@/pages/student/Registration"));
const StudentApplication = lazy(() => import("@/pages/student/Application"));
const Messages = lazy(() => import("@/pages/common/Messages"));
const StudentPayments = lazy(() => import("@/pages/student/Payments"));
const StudentScholarships = lazy(() => import("@/pages/student/Scholarships"));
const StudentApplications = lazy(() => import("@/pages/student/Applications"));
const StudentNotifications = lazy(() => import("@/pages/student/Notifications"));
const StudentSupport = lazy(() => import("@/pages/student/Support"));
const StudentAccount = lazy(() => import("@/pages/student/Account"));

const Dashboard = lazy(() => import("@/pages/admin/Dashboard"));
const Students = lazy(() => import("@/pages/admin/Students"));
const StudentDetail = lazy(() => import("@/pages/admin/StudentDetail"));
const Scholarships = lazy(() => import("@/pages/admin/Scholarships"));
const Applications = lazy(() => import("@/pages/admin/Applications"));
const Verifications = lazy(() => import("@/pages/admin/Verifications"));
const Payments = lazy(() => import("@/pages/admin/Payments"));
const Certificates = lazy(() => import("@/pages/admin/Certificates"));
const Notify = lazy(() => import("@/pages/admin/Notify"));
const Colleges = lazy(() => import("@/pages/admin/Colleges"));
const Reports = lazy(() => import("@/pages/admin/Reports"));
const Tickets = lazy(() => import("@/pages/admin/Tickets"));
const Content = lazy(() => import("@/pages/admin/Content"));
const Activity = lazy(() => import("@/pages/admin/Activity"));
const Staff = lazy(() => import("@/pages/admin/Staff"));
const PaymentVerification = lazy(() => import("@/pages/admin/PaymentVerification"));
const InfoDocs = lazy(() => import("@/pages/admin/InfoDocs"));
const StudentDocuments = lazy(() => import("@/pages/admin/StudentDocuments"));
const AnnouncementsAdmin = lazy(() => import("@/pages/admin/AnnouncementsAdmin"));
const FinanceAudit = lazy(() => import("@/pages/admin/Finance"));
const FinanceOverview = lazy(() => import("@/pages/admin/Finance").then((m) => ({ default: m.FinanceOverview })));
const FinanceCollege = lazy(() => import("@/pages/admin/Finance").then((m) => ({ default: m.FinanceCollege })));
const Settings = lazy(() => import("@/pages/admin/Settings"));

const CollegeHome = lazy(() => import("@/pages/college/Dashboard"));
const CollegeStudents = lazy(() => import("@/pages/college/Students"));
const CollegeStudentDetail = lazy(() => import("@/pages/college/StudentDetail"));
const CollegeApplications = lazy(() => import("@/pages/college/Applications"));
const CollegeRecords = lazy(() => import("@/pages/college/Records"));
const CollegeReceipts = lazy(() => import("@/pages/college/Receipts"));
const CollegeReports = lazy(() => import("@/pages/college/Reports"));
const CollegeAccount = lazy(() => import("@/pages/college/Account"));

/** Warm the other route chunks while the browser is idle, so later clicks open instantly. */
const PREFETCH: Record<string, (() => Promise<unknown>)[]> = {
  public: [() => import("@/pages/public/Login"), () => import("@/pages/public/Register"), () => import("@/pages/public/PublicScholarships")],
  STUDENT: [() => import("@/pages/student/Registration"), () => import("@/pages/student/Payments"), () => import("@/pages/student/Scholarships"), () => import("@/pages/student/Applications"), () => import("@/pages/student/Notifications"), () => import("@/pages/student/Support"), () => import("@/pages/student/Account")],
  COLLEGE: [() => import("@/pages/college/Students"), () => import("@/pages/college/StudentDetail"), () => import("@/pages/college/Applications"), () => import("@/pages/college/Account")],
  ADMIN: [() => import("@/pages/admin/Students"), () => import("@/pages/admin/StudentDetail"), () => import("@/pages/admin/Scholarships"), () => import("@/pages/admin/Applications"), () => import("@/pages/admin/Payments"), () => import("@/pages/admin/Reports"), () => import("@/pages/admin/Colleges"), () => import("@/pages/admin/Certificates"), () => import("@/pages/admin/Settings")],
};

const Fallback = () => <div className="flex h-64 items-center justify-center"><Spinner /></div>;

function Guard({ roles }: { roles: Role[] }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Fallback />;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  if (user.mustChangePassword && loc.pathname !== "/change-password") return <Navigate to="/change-password" replace />;
  return <Outlet />;
}

/** Page that needs a specific permission; shows a friendly message instead of a broken screen. */
export function NeedsPermission({ permission, superOnly, children }: { permission?: string | string[]; superOnly?: boolean; children: React.ReactNode }) {
  const { user, can } = useAuth();
  const ok = superOnly ? user?.role === "SUPER_ADMIN" : permission ? [permission].flat().some(can) : true;
  if (ok) return <>{children}</>;
  return <div className="card p-10 text-center text-slate-500"><h2 className="text-lg font-bold text-slate-800">Access restricted</h2><p className="mt-2 text-sm">Your account does not have permission to use this module. Ask a Super Admin to grant access.</p></div>;
}

export default function App() {
  const { user } = useAuth();
  const group = !user ? "public" : user.role === "SUPER_ADMIN" ? "ADMIN" : user.role;
  useEffect(() => {
    const run = () => PREFETCH[group]?.forEach((f) => f().catch(() => {}));
    const w = window as any;
    const id = w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 1500);
    return () => (w.cancelIdleCallback ? w.cancelIdleCallback(id) : clearTimeout(id));
  }, [group]);
  return (
    <Suspense fallback={<Fallback />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Landing />} />
          <Route path="/scholarships" element={<PublicScholarships />} />
          <Route path="/verify" element={<Verify />} />
          <Route path="/verify/:code" element={<Verify />} />
          <Route path="/privacy" element={<Policies kind="privacyPolicy" />} />
          <Route path="/terms" element={<Policies kind="terms" />} />
          <Route path="/refund-policy" element={<Policies kind="refundPolicy" />} />
          <Route path="/login" element={user ? <Navigate to={homeFor(user.role)} replace /> : <Login />} />
          <Route path="/register" element={user ? <Navigate to={homeFor(user.role)} replace /> : <Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ForgotPassword reset />} />
        </Route>

        <Route element={<Guard roles={["STUDENT", "ADMIN", "SUPER_ADMIN", "COLLEGE"]} />}>
          <Route path="/change-password" element={<ChangePassword />} />
        </Route>

        <Route element={<Guard roles={["STUDENT"]} />}>
          <Route path="/student" element={<PortalLayout kind="student" />}>
            <Route index element={<StudentHome />} />
            <Route path="registration" element={<Wizard />} />
            <Route path="application" element={<StudentApplication />} />
            <Route path="messages" element={<Messages />} />
            <Route path="payments" element={<StudentPayments />} />
            <Route path="scholarships" element={<StudentScholarships />} />
            <Route path="applications" element={<StudentApplications />} />
            <Route path="notifications" element={<StudentNotifications />} />
            <Route path="support" element={<StudentSupport />} />
            <Route path="account" element={<StudentAccount />} />
          </Route>
        </Route>

        <Route element={<Guard roles={["COLLEGE"]} />}>
          <Route path="/college" element={<PortalLayout kind="college" />}>
            <Route index element={<CollegeHome />} />
            <Route path="students" element={<CollegeStudents />} />
            <Route path="students/:id" element={<CollegeStudentDetail />} />
            <Route path="records" element={<CollegeRecords />} />
            <Route path="receipts" element={<CollegeReceipts />} />
            <Route path="reports" element={<CollegeReports />} />
            <Route path="applications" element={<CollegeApplications />} />
            <Route path="messages" element={<Messages />} />
            <Route path="account" element={<CollegeAccount />} />
          </Route>
        </Route>

        <Route element={<Guard roles={["ADMIN", "SUPER_ADMIN"]} />}>
          <Route path="/admin" element={<PortalLayout kind="admin" />}>
            <Route index element={<Dashboard />} />
            <Route path="students" element={<NeedsPermission permission="students.view"><Students /></NeedsPermission>} />
            <Route path="students/:id" element={<NeedsPermission permission="students.view"><StudentDetail /></NeedsPermission>} />
            <Route path="scholarships" element={<NeedsPermission permission={["scholarships.manage","applications.manage","results.update","students.view"]}><Scholarships /></NeedsPermission>} />
            <Route path="applications" element={<NeedsPermission permission={["applications.manage","results.update"]}><Applications /></NeedsPermission>} />
            <Route path="verifications" element={<NeedsPermission permission={["awards.verify","results.update"]}><Verifications /></NeedsPermission>} />
            <Route path="payments" element={<NeedsPermission permission="payments.view"><Payments /></NeedsPermission>} />
            <Route path="reg-payments" element={<NeedsPermission permission={["payments.view", "payments.verify"]}><PaymentVerification /></NeedsPermission>} />
            <Route path="info-docs" element={<NeedsPermission permission="documents.manage"><InfoDocs /></NeedsPermission>} />
            <Route path="student-documents" element={<NeedsPermission permission={["documents.manage", "documents.verify", "students.view"]}><StudentDocuments /></NeedsPermission>} />
            <Route path="messages" element={<NeedsPermission permission="notifications.send"><AnnouncementsAdmin /></NeedsPermission>} />
            <Route path="finance" element={<NeedsPermission permission={["finance.audit", "payments.verify", "reports.view"]}><FinanceOverview /></NeedsPermission>} />
            <Route path="finance/colleges/:id" element={<NeedsPermission permission={["finance.audit", "payments.verify", "reports.view"]}><FinanceCollege /></NeedsPermission>} />
            <Route path="finance/audit" element={<NeedsPermission permission={["finance.audit", "payments.verify"]}><FinanceAudit /></NeedsPermission>} />
            <Route path="certificates" element={<NeedsPermission permission="certificates.manage"><Certificates /></NeedsPermission>} />
            <Route path="notify" element={<NeedsPermission permission="notifications.send"><Notify /></NeedsPermission>} />
            <Route path="colleges" element={<NeedsPermission permission="colleges.manage"><Colleges /></NeedsPermission>} />
            <Route path="reports" element={<NeedsPermission permission="reports.view"><Reports /></NeedsPermission>} />
            <Route path="tickets" element={<NeedsPermission permission="tickets.manage"><Tickets /></NeedsPermission>} />
            <Route path="content" element={<NeedsPermission permission="content.manage"><Content /></NeedsPermission>} />
            <Route path="activity" element={<NeedsPermission superOnly><Activity /></NeedsPermission>} />
            <Route path="staff" element={<NeedsPermission superOnly><Staff /></NeedsPermission>} />
            <Route path="settings" element={<NeedsPermission superOnly><Settings /></NeedsPermission>} />
            <Route path="website" element={<NeedsPermission superOnly><Settings key="w" initial="website" /></NeedsPermission>} />
          </Route>
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
