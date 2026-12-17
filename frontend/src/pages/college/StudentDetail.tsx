import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useFetch, useTitle } from "@/lib/hooks";
import { date } from "@/lib/format";
import { Badge, ErrorBox, PageHeader, Skeleton } from "@/components/ui";

export default function CollegeStudentDetail() {
  useTitle("Student");
  const { id } = useParams();
  const { data: s, loading, error, reload } = useFetch<any>(`/college/students/${id}`);
  if (error) return <ErrorBox message={error} retry={reload} />;
  if (loading || !s) return <Skeleton className="h-64" />;
  const rows: [string, any][] = [["Registration ID", s.registrationId ?? "—"], ["Course", s.course || "—"], ["Year", s.year ?? "—"], ["PRN", s.prn || "—"], ["Mobile", s.mobile], ["Email", s.email || "—"], ["Registered on", date(s.registeredAt)]];
  return (
    <>
      <Link to="/college/students" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand"><ArrowLeft size={14} />Back</Link>
      <PageHeader title={s.fullName} actions={<Badge status={s.status} />} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-5"><h3 className="mb-3 font-bold">Details</h3><dl className="grid grid-cols-2 gap-3 text-sm">{rows.map(([k, v]) => <div key={k}><dt className="label">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl></div>
        <div className="card p-5"><h3 className="mb-3 font-bold">Scholarship applications</h3>
          {s.applicationList.length === 0 ? <p className="text-sm text-slate-400">No applications yet.</p> : <ul className="divide-y">{s.applicationList.map((a: any) => <li key={a.id} className="flex items-center justify-between gap-2 py-2 text-sm"><span><b>{a.scholarship}</b><span className="block text-xs text-slate-400">{a.provider} · {date(a.appliedAt)}</span></span><Badge status={a.status} /></li>)}</ul>}
        </div>
      </div>
    </>
  );
}
