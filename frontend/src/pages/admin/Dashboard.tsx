import { Banknote, BellRing, CheckCircle2, Clock, GraduationCap, LifeBuoy, ShieldCheck, TrendingUp, Trophy, Users, UserCheck, UserPlus, XCircle, FileWarning } from "lucide-react";
import { Link } from "react-router-dom";
import { useFetch, useTitle } from "@/lib/hooks";
import { useAuth } from "@/lib/auth";
import { inr, num, title } from "@/lib/format";
import { Bars, ChartCard, Donut, Trend } from "@/components/Charts";
import { ErrorBox, PageHeader, StatCard } from "@/components/ui";

export default function Dashboard() {
  useTitle("Dashboard");
  const { user, can } = useAuth();
  const { data: o, loading, error, reload } = useFetch<any>("/admin/overview");
  const canCharts = can("reports.view");
  const { data: a } = useFetch<any>(canCharts ? "/admin/analytics" : null);
  if (error) return <ErrorBox message={error} retry={reload} />;
  const cards: [string, any, React.ReactNode, string?][] = [
    ["Total students", num(o?.totalStudents), <Users size={18} />],
    ["Active students", num(o?.activeStudents), <UserCheck size={18} />],
    ["New registrations (30d)", num(o?.newRegistrations), <UserPlus size={18} />],
    ["Pending payments", num(o?.pendingPayments), <Clock size={18} />],
    ["Successful payments", num(o?.successfulPayments), <CheckCircle2 size={18} />],
    ["Failed payments", num(o?.failedPayments), <XCircle size={18} />],
    ["Total revenue", inr(o?.totalRevenue), <Banknote size={18} />],
    ["Scholarships", num(o?.totalScholarships), <GraduationCap size={18} />],
    ["Received scholarship", num(o?.studentsReceivedScholarship), <Trophy size={18} />],
    ["Waiting for results", num(o?.studentsWaitingForResults), <Clock size={18} />],
    ["Amount distributed", inr(o?.totalScholarshipAmount), <TrendingUp size={18} />, "Admin-approved awards"],
    ["Documents pending", num(o?.pendingDocuments), <FileWarning size={18} />],
  ];
  return (
    <>
      <PageHeader title={user?.role === "SUPER_ADMIN" ? "Super Admin dashboard" : "Staff dashboard"} subtitle={user?.role === "ADMIN" && user.collegeScope?.length ? "Figures are limited to your assigned colleges." : "Live figures from the database."} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">{cards.map(([l, v, i, h]) => <StatCard key={l} label={l} value={v} icon={i} hint={h} loading={loading} />)}</div>
      {!loading && (o?.openTickets > 0 || o?.pendingVerifications > 0) && (
        <div className="mt-4 flex flex-wrap gap-3">
          {o.pendingVerifications > 0 && <Link to="/admin/verifications" className="card flex items-center gap-2 border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800"><ShieldCheck size={16} />{o.pendingVerifications} award confirmation(s) awaiting action</Link>}
          {o.openTickets > 0 && <Link to="/admin/tickets" className="card flex items-center gap-2 px-4 py-3 text-sm font-semibold"><LifeBuoy size={16} />{o.openTickets} open support ticket(s)</Link>}
        </div>)}
      {canCharts && a && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <ChartCard title="Monthly student registrations"><Trend data={a.monthlyRegistrations} /></ChartCard>
          <ChartCard title="Monthly revenue (₹)"><Trend data={a.monthlyRevenue} money /></ChartCard>
          <ChartCard title="Scholarship distribution (awarded by category)" empty={!a.scholarshipDistribution.length}><Donut data={a.scholarshipDistribution.map((x: any) => ({ name: title(x.category), value: x.awarded }))} /></ChartCard>
          <ChartCard title="College-wise registrations" empty={!a.collegeWiseRegistrations.length}><Bars data={a.collegeWiseRegistrations} x="name" bars={[{ key: "students", name: "Students" }]} /></ChartCard>
          <ChartCard title="Scholarship-wise success" empty={!a.scholarshipWiseSuccess.length}><Bars data={a.scholarshipWiseSuccess} x="name" bars={[{ key: "applications", name: "Applications" }, { key: "awarded", name: "Awarded" }]} /></ChartCard>
          <ChartCard title="Payment statistics" empty={!a.paymentStats.length}><Donut data={a.paymentStats.map((x: any) => ({ name: title(x.status), value: x.count }))} /></ChartCard>
          <div className="lg:col-span-2"><ChartCard title="Year-wise performance (students & revenue)" empty={!a.yearWise.length}><Bars data={a.yearWise} x="label" bars={[{ key: "students", name: "Students" }, { key: "revenue", name: "Revenue ₹" }]} /></ChartCard></div>
        </div>)}
      {o?.collegeWise?.length > 0 && (
        <div className="card mt-6 overflow-x-auto">
          <h3 className="px-4 pt-4 font-bold">College-wise statistics</h3>
          <table className="mt-2 w-full min-w-[600px]"><thead className="bg-slate-50"><tr>{["College", "Students", "Registered", "Revenue", "Awarded", "Award amount"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y">{o.collegeWise.map((c: any) => <tr key={c.id}><td className="td font-semibold">{c.name}</td><td className="td">{c.students}</td><td className="td">{c.registered}</td><td className="td">{inr(c.revenue)}</td><td className="td">{c.awarded}</td><td className="td">{inr(c.awardAmount)}</td></tr>)}</tbody></table>
        </div>)}
      <p className="mt-6 text-xs text-slate-400"><BellRing className="mr-1 inline" size={12} />Award totals include only awards approved through the verification workflow.</p>
    </>
  );
}
