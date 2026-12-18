import { Link } from "react-router-dom";
import { Award, Bell, CalendarClock, CheckCircle2, CreditCard, Download, FileBadge2, Trophy, TriangleAlert } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useFetch, useTitle } from "@/lib/hooks";
import { download } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { date, daysLeft, dateTime, inr } from "@/lib/format";
import { Announcements } from "@/components/Announcements";
import { Badge, ErrorBox, PageHeader, Skeleton, StatCard } from "@/components/ui";

export default function Overview() {
  useTitle("My dashboard");
  const { user } = useAuth();
  const t = useToast();
  const { data: d, error, loading, reload } = useFetch<any>("/student/dashboard");
  const { data: n } = useFetch<any>("/notifications?pageSize=4");
  if (error) return <ErrorBox message={error} retry={reload} />;
  const registered = d?.student.status === "REGISTERED";
  const apps = d?.applications ?? {};
  const totalApps = Object.values(apps).reduce((a: number, b: any) => a + b, 0) as number;

  return (
    <>
      <PageHeader title={`Welcome, ${d?.student.fullName ?? user?.fullName ?? "Student"}`} subtitle={loading ? "" : registered ? `Registration ID: ${d.student.registrationId}` : "Complete the steps below to finish your registration."} />
      {!loading && !registered && (
        <div className="card mb-6 border-amber-200 bg-amber-50 p-5">
          <div className="flex flex-wrap items-center gap-4">
            <TriangleAlert className="text-amber-600" />
            <div className="min-w-[200px] flex-1">
              <p className="font-semibold text-amber-900">Your registration is not complete</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-amber-100"><div className="h-full rounded-full bg-amber-500 transition-all" style={{ width: `${d.completion.percent}%` }} /></div>
              <p className="mt-1 text-xs text-amber-800">{d.completion.percent}% of details and documents done{d.completion.missingFields.length > 0 && ` · missing: ${d.completion.missingFields.slice(0, 4).join(", ")}${d.completion.missingFields.length > 4 ? "…" : ""}`}</p>
            </div>
            <Link to="/student/registration" className="btn-primary">Continue registration</Link>
          </div>
        </div>
      )}
      <Announcements limit={3} />
      {registered && <div className="card mb-6 flex flex-wrap items-center gap-3 border-brand/30 bg-brand-soft p-4"><p className="min-w-[200px] flex-1 text-sm font-semibold">Your registration is confirmed. Download your confirmation, read the instructions, fill the final form and upload your documents.</p><Link to="/student/application" className="btn-primary">Open my application</Link></div>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard loading={loading} label="Registration" icon={<CheckCircle2 size={18} />} value={<Badge status={d?.student.status ?? "DRAFT"} />} />
        <StatCard loading={loading} label="Payment" icon={<CreditCard size={18} />} value={d?.payment ? <Badge status={d.payment.status} /> : <span className="text-base text-slate-400">Not paid</span>} hint={d?.payment?.paidAt && dateTime(d.payment.paidAt)} />
        <StatCard loading={loading} label="Applications" icon={<Trophy size={18} />} value={totalApps} />
        <StatCard loading={loading} label="Unread alerts" icon={<Bell size={18} />} value={d?.unreadNotifications} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="mb-3 flex items-center gap-2 font-bold"><FileBadge2 size={18} className="text-brand" />Registration certificate</h2>
          {loading ? <Skeleton className="h-16" /> : d.certificate && !d.certificate.revoked ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-brand-soft p-4">
              <div><p className="font-semibold">{d.certificate.certificateNo}</p><p className="text-xs text-slate-500">Issued {date(d.certificate.issuedAt)} · confirms registration with the consultancy only</p></div>
              <button className="btn-primary" onClick={() => download("/student/certificate/pdf", "certificate.pdf").catch(t.err)}><Download size={16} />Download PDF</button>
            </div>
          ) : d.certificate?.revoked ? <p className="text-sm text-red-600">Your certificate was revoked. Please contact support.</p> : <p className="text-sm text-slate-500">Your certificate is issued automatically after your registration fee ({inr(d?.fee?.amount)}) is paid and verified.</p>}
          <h2 className="mb-3 mt-6 flex items-center gap-2 font-bold"><Award size={18} className="text-brand" />My scholarship applications</h2>
          {Object.keys(apps).length === 0 ? <p className="text-sm text-slate-500">No applications yet. <Link className="font-semibold text-brand" to="/student/scholarships">Browse scholarships</Link></p> :
            <div className="flex flex-wrap gap-2">{Object.entries(apps).map(([k, v]) => <span key={k} className="flex items-center gap-1"><Badge status={k} /><b>{v as number}</b></span>)}</div>}
        </div>
        <div className="space-y-6">
          <div className="card p-5">
            <h2 className="mb-3 flex items-center gap-2 font-bold"><CalendarClock size={18} className="text-brand" />Upcoming deadlines</h2>
            {loading ? <Skeleton className="h-20" /> : d.upcomingDeadlines.length === 0 ? <p className="text-sm text-slate-500">Nothing closing in the next 3 weeks.</p> :
              <ul className="space-y-3">{d.upcomingDeadlines.map((x: any) => <li key={x.id} className="text-sm"><p className="font-semibold">{x.name}</p><p className="text-xs text-slate-500">{date(x.deadline)} · <b className="text-red-600">{daysLeft(x.deadline)} days left</b> · {inr(x.amount)}</p></li>)}</ul>}
          </div>
          <div className="card p-5">
            <h2 className="mb-3 flex items-center gap-2 font-bold"><Bell size={18} className="text-brand" />Latest updates</h2>
            {n?.items?.length ? <ul className="space-y-2">{n.items.map((x: any) => <li key={x.id} className="text-sm"><p className="font-semibold">{x.title}</p><p className="text-xs text-slate-400">{dateTime(x.createdAt)}</p></li>)}</ul> : <p className="text-sm text-slate-500">No updates yet.</p>}
          </div>
        </div>
      </div>
    </>
  );
}
