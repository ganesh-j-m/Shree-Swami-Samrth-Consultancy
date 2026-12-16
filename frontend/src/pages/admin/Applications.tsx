import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDebounced, useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date, dateTime, inr, title } from "@/lib/format";
import { Badge, Column, DataTable, Field, Modal, PageHeader } from "@/components/ui";

const STATUSES = ["APPLIED", "UNDER_REVIEW", "APPROVED", "REJECTED", "AWARDED", "PAYMENT_RECEIVED"];

export default function Applications() {
  useTitle("Results & status");
  const { can } = useAuth();
  const t = useToast();
  const canUpdate = can("results.update");
  const [key, setKey] = useState(0);
  const [sel, setSel] = useState<any>(null);
  const [upd, setUpd] = useState({ status: "UNDER_REVIEW", remarks: "", amount: "", awardDate: new Date().toISOString().slice(0, 10) });
  const [letter, setLetter] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState(false);
  const { data: sch } = useFetch<any>("/admin/scholarships?pageSize=100");
  const [filters, setFilters] = useState<Record<string, string>>({});

  const cols: Column<any>[] = [
    { key: "s", header: "Student", render: (a) => <div><p className="font-semibold">{a.student?.profile?.fullName ?? "—"}</p><p className="text-xs text-slate-400">{a.student?.registrationId} · {a.student?.profile?.college?.name}</p></div> },
    { key: "sc", header: "Scholarship", render: (a) => a.scholarship?.name },
    { key: "d", header: "Applied", render: (a) => date(a.appliedAt) },
    { key: "st", header: "Status", render: (a) => <Badge status={a.status} /> },
    { key: "aw", header: "Award", render: (a) => (a.award ? <span className="text-xs">{inr(a.award.amount)} · <Badge status={a.award.verificationStatus} /></span> : "—") },
  ];

  async function open(a: any) {
    const full = await api.get(`/admin/applications/${a.id}`).catch((e) => { t.err(e); return null; });
    if (!full) return;
    setSel(full); setLetter(null);
    setUpd({ status: full.status, remarks: "", amount: full.award?.amount ?? "", awardDate: full.award?.awardDate?.slice(0, 10) ?? new Date().toISOString().slice(0, 10) });
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      let awardLetterDocId: string | undefined;
      if (letter) { const fd = new FormData(); fd.set("file", letter); awardLetterDocId = (await api.upload(`/admin/applications/${sel.id}/award-letter`, fd)).id; }
      const needsAmount = ["AWARDED", "PAYMENT_RECEIVED"].includes(upd.status);
      await api.patch(`/admin/applications/${sel.id}/status`, { status: upd.status, remarks: upd.remarks, ...(needsAmount ? { amount: upd.amount, awardDate: upd.awardDate, awardLetterDocId } : {}) });
      t.ok(needsAmount ? "Updated — student has been notified" : "Status updated"); setSel(null); setKey((k) => k + 1);
    } catch (er) { t.err(er); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Scholarship results & status" subtitle="Update application status, record awards and keep a full audit trail." actions={can("applications.manage") && <button className="btn-primary" onClick={() => setAdd(true)}><Plus size={16} />Register student for scholarship</button>} />
      <DataTable<any> endpoint="/admin/applications" columns={cols} refreshKey={key} onRow={open} extraParams={filters} searchPlaceholder="Search student name, mobile, registration ID…"
        toolbar={<select className="input w-auto" aria-label="Scholarship" onChange={(e) => setFilters({ ...filters, scholarshipId: e.target.value })}><option value="">Scholarship: All</option>{sch?.items.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        filters={[{ key: "status", label: "Status", options: STATUSES.map((s) => [s, title(s)]) }]} />

      <Modal open={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.student?.profile?.fullName} — ${sel.scholarship?.name}` : ""} wide>
        {sel && <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-bold">Audit history</h3>
            <ol className="max-h-72 space-y-2 overflow-y-auto border-l-2 border-slate-100 pl-4 text-sm">{[...sel.history].reverse().map((h: any) => <li key={h.id}><b>{title(h.toStatus)}</b> <span className="text-xs text-slate-400">{dateTime(h.createdAt)}</span>{h.remarks && <p className="text-xs text-slate-500">{h.remarks}</p>}</li>)}</ol>
            {sel.award && <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-xs">Award {inr(sel.award.amount)} · {date(sel.award.awardDate)} · <Badge status={sel.award.verificationStatus} /></p>}
          </div>
          {canUpdate ? <form onSubmit={save} className="space-y-3">
            <Field label="New status"><select className="input" value={upd.status} onChange={(e) => setUpd({ ...upd, status: e.target.value })}>{STATUSES.map((s) => <option key={s} value={s}>{title(s)}</option>)}</select></Field>
            {["AWARDED", "PAYMENT_RECEIVED"].includes(upd.status) && <>
              <Field label="Amount (₹)"><input className="input" type="number" min={1} required value={upd.amount} onChange={(e) => setUpd({ ...upd, amount: e.target.value })} /></Field>
              <Field label="Award date"><input className="input" type="date" required value={upd.awardDate} onChange={(e) => setUpd({ ...upd, awardDate: e.target.value })} /></Field>
              <Field label="Award letter / proof (optional)"><input className="input" type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setLetter(e.target.files?.[0] ?? null)} /></Field></>}
            <Field label="Remarks (visible to student)"><textarea className="input" rows={2} maxLength={500} value={upd.remarks} onChange={(e) => setUpd({ ...upd, remarks: e.target.value })} /></Field>
            <button className="btn-primary w-full" disabled={busy}>Update & notify student</button>
            {sel.award && sel.award.verificationStatus === "UNVERIFIED" && <button type="button" className="btn-secondary w-full" onClick={() => api.post(`/admin/awards/${sel.award.id}/submit-for-approval`).then(() => { t.ok("Sent for verification"); setSel(null); setKey((k) => k + 1); }).catch(t.err)}>Send award for verification</button>}
          </form> : <p className="text-sm text-slate-500">You can view but not change scholarship statuses.</p>}
        </div>}
      </Modal>
      <AddApplication open={add} onClose={() => setAdd(false)} scholarships={sch?.items ?? []} onDone={() => { setAdd(false); setKey((k) => k + 1); }} />
    </>
  );
}

function AddApplication({ open, onClose, scholarships, onDone }: { open: boolean; onClose(): void; scholarships: any[]; onDone(): void }) {
  const t = useToast();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const { data } = useFetch<any>(dq.length >= 2 ? `/admin/students${qs({ q: dq, status: "REGISTERED", pageSize: 6 })}` : null, [dq]);
  const [student, setStudent] = useState<any>(null);
  const [sid, setSid] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Register a student for a scholarship">
      <div className="space-y-3">
        <div className="relative"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input className="input pl-9" placeholder="Search a registered student…" value={q} onChange={(e) => { setQ(e.target.value); setStudent(null); }} /></div>
        {!student && data?.items?.map((s: any) => <button key={s.id} className="block w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => setStudent(s)}><b>{s.profile?.fullName}</b> <span className="text-xs text-slate-400">{s.registrationId}</span></button>)}
        {student && <p className="rounded-lg bg-brand-soft p-2 text-sm">Selected: <b>{student.profile?.fullName}</b></p>}
        <select className="input" value={sid} onChange={(e) => setSid(e.target.value)}><option value="">Select scholarship…</option>{scholarships.filter((s) => s.status === "ACTIVE").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <button className="btn-primary w-full" disabled={!student || !sid} onClick={() => api.post("/admin/applications", { studentId: student.id, scholarshipId: sid }).then(() => { t.ok("Application recorded"); onDone(); }).catch(t.err)}>Register</button>
      </div>
    </Modal>
  );
}
