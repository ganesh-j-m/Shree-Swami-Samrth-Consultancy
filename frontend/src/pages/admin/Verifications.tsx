import { useState } from "react";
import { Eye } from "lucide-react";
import { api, openFile } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date, dateTime, inr } from "@/lib/format";
import { Badge, Empty, ErrorBox, Modal, PageHeader, Skeleton } from "@/components/ui";

export default function Verifications() {
  useTitle("Award verification");
  const { user } = useAuth();
  const t = useToast();
  const [tab, setTab] = useState("");
  const { data, loading, error, reload } = useFetch<any>(`/admin/verifications${tab ? `?status=${tab}` : ""}`);
  const [act, setAct] = useState<{ v: any; kind: "verify" | "approve"; decision: string } | null>(null);
  const [note, setNote] = useState("");
  const isSuper = user?.role === "SUPER_ADMIN";
  if (error) return <ErrorBox message={error} retry={reload} />;

  async function submit() {
    if (!act) return;
    try {
      if (act.kind === "verify") await api.post(`/admin/verifications/${act.v.id}/verify`, { decision: act.decision, note });
      else await api.post(`/admin/verifications/${act.v.id}/approve`, { decision: act.decision, note });
      t.ok("Done"); setAct(null); setNote(""); reload();
    } catch (e) { t.err(e); }
  }
  return (
    <>
      <PageHeader title="Scholarship award verification" subtitle="Student reports receipt → staff verify documents → Super Admin approves → public statistics update." />
      <div className="mb-4 flex gap-2">{[["", "Needs action"], ["APPROVED", "Approved"], ["REJECTED", "Rejected"]].map(([v, l]) => <button key={v} onClick={() => setTab(v)} className={tab === v ? "btn-primary" : "btn-secondary"}>{l}</button>)}</div>
      {loading ? <Skeleton className="h-40" /> : !data.items.length ? <Empty text="Nothing in this list." /> : (
        <div className="space-y-3">
          {data.items.map((v: any) => {
            const a = v.application;
            return (
              <div key={v.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p className="font-bold">{a.student?.profile?.fullName}</p><p className="text-xs text-slate-500">{a.student?.registrationId} · {a.student?.profile?.college?.name}</p><p className="mt-1 text-sm">{a.scholarship?.name}</p></div>
                  <div className="text-right"><Badge status={v.status} /><p className="mt-1 text-lg font-bold">{inr(v.reportedAmount)}</p>{a.award && <p className="text-xs text-slate-400">Recorded by staff: {inr(a.award.amount)}</p>}</div>
                </div>
                {v.studentNote && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm">“{v.studentNote}”</p>}
                <p className="mt-2 text-xs text-slate-400">Reported {dateTime(v.createdAt)}{v.adminVerifiedAt && ` · verified by staff ${date(v.adminVerifiedAt)}`}{v.adminNote && ` — ${v.adminNote}`}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {v.evidenceDocId ? <button className="btn-secondary" onClick={() => openFile(`/documents/${v.evidenceDocId}/file`).catch(t.err)}><Eye size={14} />View evidence</button> : <span className="text-xs text-amber-700">No evidence uploaded</span>}
                  {v.status === "REPORTED" && <><button className="btn-primary" onClick={() => setAct({ v, kind: "verify", decision: "VERIFY" })}>Verify documents</button><button className="btn-secondary text-red-700" onClick={() => setAct({ v, kind: "verify", decision: "REJECT" })}>Reject</button></>}
                  {v.status === "ADMIN_VERIFIED" && (isSuper ? <><button className="btn-primary" onClick={() => setAct({ v, kind: "approve", decision: "APPROVE" })}>Approve (final)</button><button className="btn-secondary text-red-700" onClick={() => setAct({ v, kind: "approve", decision: "REJECT" })}>Reject</button></> : <span className="text-xs text-slate-500">Waiting for Super Admin approval</span>)}
                </div>
              </div>);
          })}
        </div>)}
      <Modal open={!!act} onClose={() => setAct(null)} title={act ? `${act.decision === "REJECT" ? "Reject" : act.kind === "verify" ? "Verify" : "Approve"} award` : ""}>
        <p className="mb-3 text-sm text-slate-500">{act?.decision === "REJECT" ? "The student will be told why." : act?.kind === "approve" ? "Approving makes this award count in verified statistics shown publicly." : "Confirm the evidence matches the reported amount."}</p>
        <textarea className="input" rows={3} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className={`mt-3 w-full ${act?.decision === "REJECT" ? "btn-danger" : "btn-primary"}`} onClick={submit}>Confirm</button>
      </Modal>
    </>
  );
}
