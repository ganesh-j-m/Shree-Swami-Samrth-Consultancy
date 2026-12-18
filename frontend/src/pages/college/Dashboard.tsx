import { Link } from "react-router-dom";
import { Award, CheckCircle2, FileText, GraduationCap, Hourglass, Users } from "lucide-react";
import { useState } from "react";
import { useFetch, useTitle } from "@/lib/hooks";
import { Announcements } from "@/components/Announcements";
import { FySelect } from "@/components/FySelect";
import { TrendingUp } from "lucide-react";
import { inr, num, title, date } from "@/lib/format";
import { Bars, ChartCard, Donut, Trend } from "@/components/Charts";
import { ErrorBox, PageHeader, StatCard } from "@/components/ui";

export default function CollegeDashboard() {
  useTitle("College dashboard");
  const { data: me } = useFetch<any>("/college/me");
  const { data: o, loading, error, reload } = useFetch<any>("/college/overview");
  const [fy, setFy] = useState<number | undefined>();
  const { data: an, loading: anLoading } = useFetch<any>(`/college/analytics${fy ? `?fy=${fy}` : ""}`);
  const a = an?.stats;
  const fin: [string, any, string?][] = [
    ["Registered students", num(a?.registeredStudents)], ["Registration fees", inr(a?.registrationFees)], ["Verified registrations", num(a?.verifiedRegistrations)], ["Pending registrations", num(a?.pendingRegistrations), "Payment waiting for Admin"],
    ["Receiving scholarship", num(a?.recipients)], ["Not receiving", num(a?.nonRecipients)], ["Rejected applications", num(a?.rejectedApplications)], ["Waiting applications", num(a?.waitingApplications)],
    ["Amount received (verified)", inr(a?.amountReceived), `${a?.pendingReceiptCount ?? 0} entries awaiting verification`], ["Amount distributed", inr(a?.amountDistributed)], ["Outstanding", inr(a?.outstanding)],
    ["Annual growth", a?.growthPercent == null ? "n/a" : `${a.growthPercent > 0 ? "+" : ""}${a.growthPercent}%`, `vs ${a?.previousYearRegistered ?? 0} last year`],
  ];
  if (error) return <ErrorBox message={error} retry={reload} />;
  const st = o?.applications?.byStatus ?? {};
  const cards: [string, any, React.ReactNode][] = [
    ["Total students", num(o?.students.total), <Users size={18} />],
    ["Registered", num(o?.students.registered), <CheckCircle2 size={18} />],
    ["Profile submitted", num(o?.students.submitted), <Hourglass size={18} />],
    ["Certificates issued", num(o?.certificates), <FileText size={18} />],
    ["Scholarship applications", num(o?.applications.total), <GraduationCap size={18} />],
    ["Students awarded", num(o?.awardedStudents), <Award size={18} />],
  ];
  return (
    <>
      <PageHeader title={me?.name ?? "College dashboard"} subtitle={me ? `${me.university ?? ""}${me.district ? " · " + me.district : ""}${me.agreementDate ? " · Partner since " + date(me.agreementDate) : ""}` : "Your college's students and scholarship progress."} />
      <Announcements limit={3} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-lg font-bold"><TrendingUp size={20} className="text-brand" />Annual analytics {an && <span className="text-slate-400">{an.label}</span>}</h2>{an && <FySelect years={an.years} value={fy ?? an.fy} onChange={setFy} />}</div>
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">{fin.map(([l, v, h]) => <StatCard key={l} label={l} value={v} hint={h} loading={anLoading} />)}</div>
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <ChartCard title="Registrations per month" empty={!an?.monthly?.some((m: any) => m.registrations)}><Bars data={an?.monthly ?? []} x="month" bars={[{ key: "registrations", name: "Registrations" }]} /></ChartCard>
        <ChartCard title="Scholarship received per month (₹)" empty={!an?.monthly?.some((m: any) => m.received)}><Bars money data={an?.monthly ?? []} x="month" bars={[{ key: "received", name: "Received" }]} /></ChartCard>
      </div>
      <h2 className="mb-3 text-lg font-bold">All-time overview</h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">{cards.map(([l, v, i]) => <StatCard key={l} label={l} value={v} icon={i} loading={loading} />)}</div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <ChartCard title="New students per month" empty={!o?.monthly?.length}><Trend data={(o?.monthly ?? []).map((m: any) => ({ month: m.month, value: m.students }))} /></ChartCard>
        <ChartCard title="Application status" empty={!Object.keys(st).length}><Donut data={Object.entries(st).map(([k, v]) => ({ name: title(k), value: v as number }))} /></ChartCard>
        <div className="lg:col-span-2"><ChartCard title="Students by course" empty={!o?.byCourse?.length}><Bars data={o?.byCourse ?? []} x="course" bars={[{ key: "students", name: "Students" }]} /></ChartCard></div>
      </div>
      <p className="mt-6 text-sm text-slate-500">This portal shows only your college's students. <Link to="/college/students" className="font-semibold text-brand">View student list →</Link></p>
    </>
  );
}
