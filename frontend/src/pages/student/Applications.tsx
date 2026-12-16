import { useState } from "react";
import { CheckCircle2, Clock, FileCheck2 } from "lucide-react";
import { useFetch, useTitle } from "@/lib/hooks";
import { api } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { date, dateTime, inr, title } from "@/lib/format";
import { Badge, Empty, ErrorBox, Field, Modal, PageHeader, Skeleton } from "@/components/ui";

export default function Applications() {
  useTitle("My applications");
  const t = useToast();
  const { data, loading, error, reload } = useFetch<any[]>("/student/applications");
  const [target, setTarget] = useState<any>(null);
  const [f, setF] = useState({ amount: "", note: "" });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorBox message={error} retry={reload} />;

  async function report(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const fd = new FormData(); fd.set("amount", f.amount); if (f.note) fd.set("note", f.note); if (file) fd.set("file", file);
    try { await api.upload(`/student/applications/${target.id}/report-award`, fd); t.ok("Submitted for verification"); setTarget(null); setFile(null); setF({ amount: "", note: "" }); reload(); } catch (er) { t.err(er); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHeader title="My applications" subtitle="Every status change is recorded here with the team's remarks." />
      {loading ? <Skeleton className="h-40" /> : !data?.length ? <Empty text="You haven't applied for any scholarship yet." /> : (
        <div className="space-y-4">
          {data.map((a) => {
            const v = a.verifications?.[0];
            const canReport = ["AWARDED", "PAYMENT_RECEIVED"].includes(a.status) && (!v || v.status === "REJECTED");
            return (
              <div key={a.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><h3 className="font-bold">{a.scholarship.name}</h3><p className="text-xs text-slate-500">{a.scholarship.provider} · applied {date(a.appliedAt)}</p></div>
                  <Badge status={a.status} />
                </div>
                {a.remarks && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm"><b>Remarks:</b> {a.remarks}</p>}
                {a.award && (
                  <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 p-3 text-sm">
                    <FileCheck2 className="text-emerald-600" /><span>Award recorded: <b>{inr(a.award.amount)}</b> on {date(a.award.awardDate)}</span>
                    <span className="ml-auto flex items-center gap-1 text-xs">{a.award.verificationStatus === "APPROVED" ? <><CheckCircle2 size={14} className="text-emerald-600" />Verified</> : <><Clock size={14} className="text-amber-600" />{title(a.award.verificationStatus)}</>}</span>
                  </div>)}
                {v && <p className="mt-2 text-xs text-slate-500">Your confirmation: {title(v.status)}{v.adminNote ? ` — ${v.adminNote}` : ""}{v.approverNote ? ` — ${v.approverNote}` : ""}</p>}
                {canReport && <button className="btn-primary mt-3" onClick={() => { setTarget(a); setF({ amount: a.award?.amount ?? "", note: "" }); }}>I received this scholarship</button>}
                <ol className="mt-4 space-y-2 border-l-2 border-slate-100 pl-4">
                  {[...a.history].reverse().map((h: any) => <li key={h.id} className="relative text-sm"><span className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand" /><b>{title(h.toStatus)}</b> <span className="text-xs text-slate-400">{dateTime(h.createdAt)}</span>{h.remarks && <p className="text-xs text-slate-500">{h.remarks}</p>}</li>)}
                </ol>
              </div>);
          })}
        </div>)}
      <Modal open={!!target} onClose={() => setTarget(null)} title="Confirm scholarship received">
        <form onSubmit={report} className="space-y-4">
          <p className="text-sm text-slate-500">Tell us the amount you actually received and attach proof (bank SMS/statement, award letter). Our team verifies it and a Super Admin gives final approval before it counts anywhere publicly.</p>
          <Field label="Amount received (₹)"><input className="input" type="number" min={1} required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Proof (JPG, PNG or PDF)"><input type="file" className="input" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <Field label="Note (optional)"><textarea className="input" rows={2} maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <button className="btn-primary w-full" disabled={busy}>Submit for verification</button>
        </form>
      </Modal>
    </>
  );
}
