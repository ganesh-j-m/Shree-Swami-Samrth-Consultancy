import { useEffect, useRef, useState } from "react";
import { Check, Download, X } from "lucide-react";
import { api, download } from "@/lib/api";
import { BlobImg } from "@/lib/blob";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { useAuth } from "@/lib/auth";
import { dateTime, inr } from "@/lib/format";
import { Badge, DataTable, Field, Modal, PageHeader } from "@/components/ui";

const TONE: Record<string, string> = { PENDING_VERIFICATION: "PENDING", SUCCESS: "VERIFIED", REJECTED: "REJECTED" };

function Detail({ id, onClose, onDone }: { id: string; onClose(): void; onDone(): void }) {
  const t = useToast();
  const { can } = useAuth();
  const { data: p, reload } = useFetch<any>(`/admin/payment-qr/${id}`);
  const [reason, setReason] = useState(""), [remarks, setRemarks] = useState(""), [busy, setBusy] = useState(false);
  const act = async (what: "approve" | "reject") => {
    setBusy(true);
    try { await api.post(`/admin/payment-qr/${id}/${what}`, what === "approve" ? { remarks: remarks || undefined } : { reason }); t.ok(what === "approve" ? "Payment verified – student is now registered" : "Payment rejected"); onDone(); onClose(); } catch (e) { t.err(e); reload(); } finally { setBusy(false); }
  };
  const pr = p?.student?.profile;
  return (
    <Modal open onClose={onClose} title={`Payment ${p?.referenceId ?? ""}`} wide>
      {!p ? <div className="skeleton h-40" /> : (
        <div className="grid gap-5 md:grid-cols-2">
          <div><BlobImg path={`/admin/payment-qr/${id}/proof`} alt="Payment screenshot" className="max-h-[420px] w-full rounded-xl border object-contain" />
            <button className="btn-secondary mt-2" onClick={() => download(`/admin/payment-qr/${id}/proof?download=1`, `${p.referenceId}-proof.jpg`).catch(t.err)}><Download size={14} />Download proof</button></div>
          <div className="space-y-3 text-sm">
            <dl className="space-y-1">{([["Student", pr?.fullName], ["Mobile", pr?.mobile], ["College", pr?.college?.name], ["Reference ID", p.referenceId], ["UTR / transaction ID", p.utr], ["Amount to receive", inr(p.amount)], ["Submitted", dateTime(p.submittedAt)]] as [string, any][]).map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b py-1"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{v || "—"}</dd></div>)}</dl>
            <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Approve only after you see this exact amount and UTR credited in the consultancy bank/UPI account. A screenshot alone is not proof.</p>
            {p.status === "PENDING_VERIFICATION" && can("payments.verify") ? (
              <div className="space-y-2"><Field label="Approval note (optional)"><input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={300} /></Field>
                <button className="btn-primary w-full" disabled={busy} onClick={() => act("approve")}><Check size={16} />Approve – confirm registration</button>
                <Field label="Rejection reason (shown to the student)"><textarea className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
                <button className="btn-danger w-full" disabled={busy || reason.trim().length < 5} onClick={() => act("reject")}><X size={16} />Reject payment</button></div>
            ) : <div><Badge status={TONE[p.status] ?? p.status} label={p.status === "SUCCESS" ? "Verified" : undefined} />{p.rejectionReason && <p className="mt-1 text-red-600">{p.rejectionReason}</p>}</div>}
            <div><p className="label">Verification history</p><ul className="space-y-1 text-xs">{p.reviews.map((r: any) => <li key={r.id} className="rounded bg-slate-50 p-2"><b>{r.action}</b> · {r.by ?? "student"} · {dateTime(r.createdAt)}{r.remarks && <> · {r.remarks}</>}</li>)}</ul></div>
          </div>
        </div>)}
    </Modal>
  );
}

function QrSettings() {
  const t = useToast();
  const { data: c, reload } = useFetch<any>("/admin/payment-qr/config");
  const [f, setF] = useState<any>(null);
  const [v, setV] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (c) setF({ mode: c.mode, payeeName: c.payeeName, upiId: c.upiId, instructions: c.instructions, amount: c.fee?.amount }); }, [c]);
  if (!f) return <div className="skeleton h-40" />;
  const save = async () => { try { await api.put("/admin/payment-qr/config", { ...f, amount: Number(f.amount) }); t.ok("Payment settings saved"); reload(); } catch (e) { t.err(e); } };
  const up = async (file?: File) => { if (!file) return; const fd = new FormData(); fd.set("file", file); try { await api.upload("/admin/payment-qr/image", fd); t.ok("QR code updated"); setV(v + 1); reload(); } catch (e) { t.err(e); } };
  return (
    <div className="grid gap-5 md:grid-cols-[280px_1fr]">
      <div className="card p-4 text-center"><p className="label">Current QR code</p>{c.hasQr ? <BlobImg key={v} path="/admin/payment-qr/image" alt="QR" className="mx-auto aspect-square w-56 object-contain" /> : <p className="py-10 text-sm text-slate-400">No QR uploaded</p>}
        <input ref={file} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => up(e.target.files?.[0])} /><button className="btn-secondary mt-3" onClick={() => file.current?.click()}>Upload / replace QR</button></div>
      <div className="card space-y-3 p-4">
        <Field label="Registration payment mode" hint="QR = student pays by QR and you verify. Online = Razorpay gateway (needs keys on the server)."><select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="QR">QR + screenshot (manual verification)</option><option value="ONLINE">Online gateway</option></select></Field>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="Registration fee (₹)"><input className="input" type="number" min="1" value={f.amount ?? ""} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field><Field label="Payee name"><input className="input" value={f.payeeName} onChange={(e) => setF({ ...f, payeeName: e.target.value })} /></Field><Field label="UPI ID"><input className="input" value={f.upiId} onChange={(e) => setF({ ...f, upiId: e.target.value })} /></Field></div>
        <Field label="Payment instructions shown to students"><textarea className="input mr" rows={5} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
        <button className="btn-primary" onClick={save}>Save settings</button>
      </div>
    </div>
  );
}

export default function PaymentVerification() {
  useTitle("Payment verification");
  const [tab, setTab] = useState<"queue" | "qr">("queue");
  const [sel, setSel] = useState<string | null>(null);
  const [k, setK] = useState(0);
  const { can } = useAuth();
  return (
    <>
      <PageHeader title="Registration payments" subtitle="Verify QR payments, search by student, reference or UTR, and manage the payment QR." />
      <div className="mb-4 flex gap-2">{([["queue", "Verification queue"], ["qr", "QR code & fee"]] as const).filter(([x]) => x === "queue" || can("payments.verify")).map(([x, l]) => <button key={x} onClick={() => setTab(x)} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === x ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{l}</button>)}</div>
      {tab === "queue" ? (
        <DataTable<any> endpoint="/admin/payment-qr/queue" refreshKey={k} onRow={(r) => setSel(r.id)} searchPlaceholder="Search student, mobile, reference ID, UTR…"
          filters={[{ key: "status", label: "Status", options: [["PENDING_VERIFICATION", "Pending verification"], ["SUCCESS", "Verified"], ["REJECTED", "Rejected"], ["ALL", "All"]] }]}
          columns={[
            { key: "referenceId", header: "Reference", render: (r) => <span className="font-mono text-xs">{r.referenceId}</span> },
            { key: "student", header: "Student", render: (r) => <div><p className="font-semibold">{r.student?.profile?.fullName}</p><p className="text-xs text-slate-400">{r.student?.profile?.mobile} · {r.student?.profile?.college?.name}</p></div> },
            { key: "utr", header: "UTR", render: (r) => <span className="font-mono text-xs">{r.utr}</span> }, { key: "amount", header: "Amount", render: (r) => inr(r.amount) },
            { key: "submittedAt", header: "Submitted", render: (r) => dateTime(r.submittedAt) },
            { key: "status", header: "Status", render: (r) => <Badge status={TONE[r.status] ?? r.status} label={r.status === "SUCCESS" ? "Verified" : undefined} /> },
          ]} />
      ) : <QrSettings />}
      {sel && <Detail id={sel} onClose={() => setSel(null)} onDone={() => setK(k + 1)} />}
    </>
  );
}
