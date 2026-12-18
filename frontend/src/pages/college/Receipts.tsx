import { useState } from "react";
import { Plus } from "lucide-react";
import { api } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date, inr } from "@/lib/format";
import { Badge, DataTable, Field, Modal, PageHeader, StatCard } from "@/components/ui";

export default function Receipts() {
  useTitle("Received scholarship payments");
  const t = useToast();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ studentName: "", studentMobile: "", category: "", amount: "", paymentDate: new Date().toISOString().slice(0, 10), txnRef: "" });
  const { data: me } = useFetch<any>("/college/me");
  const { data: sum } = useFetch<any>("/college/receipts?pageSize=1", [key]);
  const tot = sum?.totals ?? {};
  async function save() {
    setBusy(true);
    try { const r = await api.post("/college/receipts", { ...f, amount: Number(f.amount), category: f.category || undefined }); t.ok(r.matched ? "Saved – matched to a registered student. Waiting for Admin verification." : "Saved – no registration record found for this mobile. Waiting for Admin verification."); setOpen(false); setKey(key + 1); setF({ ...f, studentName: "", studentMobile: "", amount: "", txnRef: "" }); } catch (e) { t.err(e); } finally { setBusy(false); }
  }
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const ok = f.studentName.trim().length > 1 && /^\d{10}$/.test(f.studentMobile) && Number(f.amount) > 0 && f.txnRef.trim().length >= 4 && f.paymentDate;
  return (
    <>
      <PageHeader title="Received scholarship payments" subtitle="Enter scholarship money your college actually received. An entry counts as confirmed only after the Admin verifies it." actions={<button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} />Add payment</button>} />
      <div className="mb-5 grid grid-cols-2 gap-4 md:grid-cols-3">
        <StatCard label="Verified amount" value={inr(tot.VERIFIED?.amount)} hint={`${tot.VERIFIED?.count ?? 0} payments`} />
        <StatCard label="Waiting for verification" value={inr(tot.PENDING?.amount)} hint={`${tot.PENDING?.count ?? 0} entries – not counted yet`} />
        <StatCard label="Rejected" value={`${tot.REJECTED?.count ?? 0}`} />
      </div>
      <DataTable<any> endpoint="/college/receipts" refreshKey={key} searchPlaceholder="Search student, mobile, transaction ref…" filters={[{ key: "status", label: "Status", options: [["PENDING", "Pending"], ["VERIFIED", "Verified"], ["REJECTED", "Rejected"]] }]}
        columns={[
          { key: "studentName", header: "Student", render: (r) => <span className="font-semibold">{r.studentName}</span> }, { key: "studentMobile", header: "Mobile" }, { key: "collegeName", header: "College" },
          { key: "category", header: "Category", render: (r) => r.category || "—" }, { key: "amount", header: "Amount", render: (r) => <b>{inr(r.amount)}</b> }, { key: "paymentDate", header: "Payment date", render: (r) => date(r.paymentDate) },
          { key: "txnRef", header: "Transaction ref", render: (r) => <span className="font-mono text-xs">{r.txnRef}</span> },
          { key: "status", header: "Verification", render: (r) => <div><Badge status={r.status} />{!r.matched && <p className="mt-1 text-[11px] text-amber-700">No registration record</p>}{r.status === "REJECTED" && r.remarks && <p className="mt-1 text-[11px] text-red-600">{r.remarks}</p>}</div> },
        ]} />
      <Modal open={open} onClose={() => setOpen(false)} title="Add received scholarship payment">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Student name *"><input className="input" value={f.studentName} onChange={set("studentName")} /></Field>
          <Field label="Student mobile *" hint="10 digits – used to match the registration"><input className="input" inputMode="numeric" maxLength={10} value={f.studentMobile} onChange={(e) => setF({ ...f, studentMobile: e.target.value.replace(/\D/g, "") })} /></Field>
          <Field label="College"><input className="input bg-slate-50" value={me?.name ?? ""} readOnly /></Field>
          <Field label="Scholarship category"><input className="input" value={f.category} onChange={set("category")} placeholder="e.g. COLLEGE, CORPORATE" /></Field>
          <Field label="Amount received (₹) *"><input className="input" type="number" min="1" step="0.01" value={f.amount} onChange={set("amount")} /></Field>
          <Field label="Payment date *"><input className="input" type="date" max={new Date().toISOString().slice(0, 10)} value={f.paymentDate} onChange={set("paymentDate")} /></Field>
          <div className="sm:col-span-2"><Field label="Transaction reference *" hint="Must be unique. Entries cannot be edited later – the Admin audits every amount."><input className="input font-mono" value={f.txnRef} onChange={set("txnRef")} /></Field></div>
        </div>
        <div className="mt-4 flex justify-end gap-2"><button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary" disabled={!ok || busy} onClick={save}>Save entry</button></div>
      </Modal>
    </>
  );
}
