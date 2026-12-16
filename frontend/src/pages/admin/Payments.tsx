import { useState } from "react";
import { Banknote, CheckCircle2, Clock, Download, RefreshCcw, Undo2, XCircle } from "lucide-react";
import { api, download, qs } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { dateTime, inr, num } from "@/lib/format";
import { Badge, Column, Confirm, DataTable, Field, Modal, PageHeader, StatCard } from "@/components/ui";

export default function Payments() {
  useTitle("Payments");
  const { user } = useAuth();
  const t = useToast();
  const isSuper = user?.role === "SUPER_ADMIN";
  const { data: sum, reload: reloadSum } = useFetch<any>("/admin/payments/summary");
  const { data: ref } = useFetch<any>("/public/reference");
  const [key, setKey] = useState(0);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [refund, setRefund] = useState<any>(null);
  const [reason, setReason] = useState("");
  const [off, setOff] = useState(false);
  const [of, setOf] = useState({ studentId: "", amount: "500", reference: "" });
  const done = () => { setKey((k) => k + 1); reloadSum(); };

  const cols: Column<any>[] = [
    { key: "r", header: "Receipt", render: (p) => <span className="font-mono text-xs">{p.receiptNo}</span> },
    { key: "s", header: "Student", render: (p) => <div><p className="font-semibold">{p.student?.profile?.fullName ?? "—"}</p><p className="text-xs text-slate-400">{p.student?.registrationId ?? p.student?.user?.loginId}</p></div> },
    { key: "tx", header: "Gateway order / txn", render: (p) => <span className="font-mono text-[11px] text-slate-500">{p.transactions?.find((x: any) => x.razorpayPaymentId)?.razorpayPaymentId ?? p.razorpayOrderId ?? "—"}</span> },
    { key: "d", header: "Date", render: (p) => dateTime(p.paidAt ?? p.createdAt) },
    { key: "a", header: "Amount", render: (p) => <b>{inr(p.amount)}</b> },
    { key: "m", header: "Method", render: (p) => p.method },
    { key: "st", header: "Status", render: (p) => <div><Badge status={p.status} />{p.failureReason && <p className="mt-0.5 max-w-[180px] text-[11px] text-slate-400">{p.failureReason}</p>}</div> },
    { key: "x", header: "", render: (p) => (
      <div className="flex justify-end gap-1">
        {["SUCCESS", "REFUNDED"].includes(p.status) && <button aria-label="Receipt" title="Receipt" className="btn-ghost p-2" onClick={() => download(`/admin/payments/${p.id}/receipt`, "receipt.pdf").catch(t.err)}><Download size={15} /></button>}
        {["PENDING", "CREATED"].includes(p.status) && <button aria-label="Reconcile" title="Reconcile with gateway" className="btn-ghost p-2" onClick={() => api.post(`/admin/payments/${p.id}/reconcile`).then((r) => { t.ok(`Reconciled: ${r.status ?? "checked"}`); done(); }).catch(t.err)}><RefreshCcw size={15} /></button>}
        {isSuper && p.status === "SUCCESS" && <button aria-label="Refund" title="Refund" className="btn-ghost p-2 text-red-600" onClick={() => setRefund(p)}><Undo2 size={15} /></button>}
      </div>) },
  ];
  const S = (k: string) => sum?.[k] ?? { count: 0, amount: 0 };
  return (
    <>
      <PageHeader title="Payments" subtitle="A payment becomes SUCCESS only after server-side verification with the gateway." actions={<>
        <button className="btn-secondary" onClick={() => download("/admin/reports/payments" + qs({ format: "xlsx", ...filters }), "payments.xlsx").catch(t.err)}>Export Excel</button>
        <button className="btn-secondary" onClick={() => download("/admin/reports/payments" + qs({ format: "pdf", ...filters }), "payments.pdf").catch(t.err)}>Export PDF</button>
        {isSuper && <button className="btn-primary" onClick={() => setOff(true)}><Banknote size={16} />Record offline payment</button>}</>} />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Successful" icon={<CheckCircle2 size={18} />} value={num(S("SUCCESS").count)} hint={inr(S("SUCCESS").amount)} />
        <StatCard label="Pending" icon={<Clock size={18} />} value={num(S("PENDING").count + S("CREATED").count)} hint={inr(S("PENDING").amount + S("CREATED").amount)} />
        <StatCard label="Failed" icon={<XCircle size={18} />} value={num(S("FAILED").count)} hint={inr(S("FAILED").amount)} />
        <StatCard label="Refunded" icon={<Undo2 size={18} />} value={num(S("REFUNDED").count)} hint={inr(S("REFUNDED").amount)} />
      </div>
      <DataTable<any> endpoint="/admin/payments" columns={cols} refreshKey={key} extraParams={filters} searchPlaceholder="Search receipt, transaction ID, student…"
        filters={[{ key: "status", label: "Status", options: [["SUCCESS", "Success"], ["PENDING", "Pending"], ["FAILED", "Failed"], ["REFUNDED", "Refunded"]] }]}
        toolbar={<><select className="input w-auto" aria-label="College" onChange={(e) => setFilters({ ...filters, collegeId: e.target.value })}><option value="">College: All</option>{ref?.colleges.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <input type="date" className="input w-auto" aria-label="From" onChange={(e) => setFilters({ ...filters, from: e.target.value })} /><input type="date" className="input w-auto" aria-label="To" onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></>} />
      <Confirm danger open={!!refund} onClose={() => setRefund(null)} title="Refund payment?" text="This revokes the student's certificate and sets them back to 'Submitted'. Issue the actual refund through your payment gateway dashboard." onConfirm={() => reason.trim().length < 5 ? t.err(new Error("Enter a reason (min 5 characters)")) : api.post(`/admin/payments/${refund.id}/refund`, { reason }).then(() => { t.ok("Refund recorded"); setRefund(null); setReason(""); done(); }).catch(t.err)}>
        <textarea className="input mt-3" rows={2} placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Confirm>
      <Modal open={off} onClose={() => setOff(false)} title="Record offline payment">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await api.post("/admin/payments/offline", { ...of, amount: Number(of.amount) }); t.ok("Recorded — student is registered"); setOff(false); done(); } catch (er) { t.err(er); } }}>
          <p className="text-xs text-slate-500">For cash/UPI received directly. This registers the student and issues the certificate, so enter the reference carefully.</p>
          <Field label="Student ID (from the student's profile URL)"><input className="input" required value={of.studentId} onChange={(e) => setOf({ ...of, studentId: e.target.value })} /></Field>
          <Field label="Amount (₹)"><input className="input" type="number" required value={of.amount} onChange={(e) => setOf({ ...of, amount: e.target.value })} /></Field>
          <Field label="Receipt / UTR reference"><input className="input" required minLength={3} value={of.reference} onChange={(e) => setOf({ ...of, reference: e.target.value })} /></Field>
          <button className="btn-primary w-full">Record payment</button>
        </form>
      </Modal>
    </>
  );
}
