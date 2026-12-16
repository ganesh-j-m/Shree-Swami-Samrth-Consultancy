import { useState } from "react";
import { Calendar, ExternalLink, ListChecks } from "lucide-react";
import { useFetch, useTitle } from "@/lib/hooks";
import { api, qs } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { date, daysLeft, inr, title } from "@/lib/format";
import { Badge, Confirm, DemoTag, Empty, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { Link } from "react-router-dom";

export default function Scholarships() {
  useTitle("Scholarships");
  const t = useToast();
  const { user } = useAuth();
  const [view, setView] = useState<"list" | "calendar">("list");
  const [cat, setCat] = useState("");
  const { data, loading, error, reload } = useFetch<any>("/student/scholarships" + qs({ category: cat, pageSize: 50 }));
  const [target, setTarget] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const registered = user?.student?.status === "REGISTERED";
  if (error) return <ErrorBox message={error} retry={reload} />;
  const items: any[] = data?.items ?? [];
  const byMonth = items.filter((s) => s.deadline).sort((a, b) => +new Date(a.deadline) - +new Date(b.deadline)).reduce((m: Record<string, any[]>, s) => { const k = new Date(s.deadline).toLocaleDateString("en-IN", { month: "long", year: "numeric" }); (m[k] ||= []).push(s); return m; }, {});

  return (
    <>
      <PageHeader title="Available scholarships" subtitle="Check eligibility and documents, then apply with one click." actions={<div className="flex gap-2"><button className={view === "list" ? "btn-primary" : "btn-secondary"} onClick={() => setView("list")}>List</button><button className={view === "calendar" ? "btn-primary" : "btn-secondary"} onClick={() => setView("calendar")}><Calendar size={16} />Deadline calendar</button></div>} />
      {!registered && <div className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">Complete your registration and payment to apply. <Link to="/student/registration" className="font-semibold underline">Go to registration</Link></div>}
      <select className="input mb-4 w-auto" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{["PRIVATE", "COLLEGE", "CORPORATE", "MERIT_BASED", "NEED_BASED", "INSTITUTIONAL"].map((c) => <option key={c} value={c}>{title(c)}</option>)}</select>
      {loading && !data ? <Skeleton className="h-40" /> : items.length === 0 ? <Empty text="No scholarships match." /> : view === "calendar" ? (
        <div className="space-y-6">{Object.entries(byMonth).map(([m, list]) => <div key={m}><h3 className="mb-2 font-bold">{m}</h3><div className="card divide-y">{list.map((s) => <div key={s.id} className="flex items-center justify-between px-4 py-3 text-sm"><div><p className="font-semibold">{s.name}</p><p className="text-xs text-slate-500">{s.provider}</p></div><div className="text-right"><p className="font-semibold">{date(s.deadline)}</p>{(daysLeft(s.deadline) ?? -1) >= 0 && <p className="text-xs text-red-600">{daysLeft(s.deadline)} days left</p>}</div></div>)}</div></div>)}</div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map((s) => {
            const closed = s.status !== "ACTIVE" || (daysLeft(s.deadline) ?? 1) < 0;
            return (
              <div key={s.id} className="card flex flex-col p-5">
                <div className="flex items-start justify-between gap-2"><div><h3 className="font-bold">{s.name}<DemoTag show={s.isDemo} /></h3><p className="text-xs text-slate-500">{s.provider} · {title(s.category)}</p></div><Badge status={s.status} /></div>
                <p className="mt-3 text-sm text-slate-600"><b>Eligibility:</b> {s.eligibility}</p>
                {s.requiredDocuments?.length > 0 && <p className="mt-2 flex gap-1 text-sm text-slate-600"><ListChecks size={16} className="mt-0.5 shrink-0" /><span><b>Documents:</b> {s.requiredDocuments.join(", ")}</span></p>}
                {s.terms && <p className="mt-2 line-clamp-2 text-xs text-slate-400">{s.terms}</p>}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="text-sm"><b className="text-brand">{s.amount ? inr(s.amount) : "Varies"}</b><span className="ml-3 text-xs text-slate-500">Deadline {date(s.deadline)}</span></div>
                  <div className="flex gap-2">
                    {s.applicationLink && <a href={s.applicationLink} target="_blank" rel="noopener noreferrer" className="btn-secondary px-3 py-1.5"><ExternalLink size={14} />Official link</a>}
                    {s.applicationStatus ? <Badge status={s.applicationStatus} /> : <button className="btn-primary px-3 py-1.5" disabled={closed || !registered} onClick={() => setTarget(s)}>{closed ? "Closed" : "Apply"}</button>}
                  </div>
                </div>
              </div>);
          })}
        </div>)}
      <Confirm open={!!target} onClose={() => setTarget(null)} busy={busy} title="Apply for this scholarship?" text={target ? `We will register your application for “${target.name}” and track its status here. Applying with us does not guarantee selection.` : ""}
        onConfirm={async () => { setBusy(true); try { await api.post(`/student/scholarships/${target.id}/apply`); t.ok("Application recorded"); setTarget(null); reload(); } catch (e) { t.err(e); } finally { setBusy(false); } }} />
    </>
  );
}
