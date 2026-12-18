import { useEffect, useRef, useState } from "react";
import { Check, Clock, Loader2, Upload, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { BlobImg } from "@/lib/blob";
import { useFetch } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { dateTime, inr } from "@/lib/format";

/** Registration payment by QR + screenshot. Registration is confirmed only after an Admin verifies it. */
export function QrPayment({ onChanged, missing = [] }: { onChanged(): void | Promise<void>; missing?: string[] }) {
  const t = useToast();
  const { data: d, reload, loading } = useFetch<any>("/student/flow/payment");
  const [utr, setUtr] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const status = d?.payment?.status;

  useEffect(() => { // controlled auto-refresh while waiting for the Admin
    if (status !== "PENDING_VERIFICATION") return;
    const id = setInterval(async () => { await reload(); await onChanged(); }, 15000);
    return () => clearInterval(id);
  }, [status]);

  const pick = (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return t.err(new Error("Upload a screenshot as JPG, PNG or WebP"));
    if (f.size > 5 * 1024 * 1024) return t.err(new Error("Screenshot must be below 5 MB"));
    setFile(f);
  };
  async function submit() {
    if (!file) return t.err(new Error("Choose the payment screenshot"));
    setBusy(true);
    try {
      await api.post("/student/profile/submit");
      const f = new FormData(); f.set("utr", utr.trim()); f.set("file", file);
      await api.upload("/student/flow/payment/submit", f);
      t.ok("Payment proof sent for verification"); setFile(null); setUtr(""); await reload(); await onChanged();
    } catch (e) { t.err(e); } finally { setBusy(false); }
  }
  if (loading || !d) return <div className="skeleton h-40" />;

  if (d.registered || status === "SUCCESS") return (
    <div className="py-6 text-center"><div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><Check size={32} /></div>
      <h2 className="mt-4 text-xl font-bold">Payment verified – you are registered!</h2><p className="mt-1 text-sm text-slate-500">Open “My application” to download your confirmation and continue.</p></div>
  );
  if (status === "PENDING_VERIFICATION") return (
    <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-5">
      <div className="flex items-center gap-2 font-bold text-amber-900"><Clock size={20} />Waiting for Admin verification</div>
      <p className="text-sm text-amber-900">Payment reference: <b className="font-mono">{d.payment.referenceId}</b> · UTR {d.payment.utr} · sent {dateTime(d.payment.submittedAt)}</p>
      <p className="text-xs text-amber-800">Your registration is <b>not confirmed yet</b>. It is confirmed only after the Admin checks that the money reached the consultancy account. This page refreshes automatically.</p>
    </div>
  );
  return (
    <div className="space-y-4">
      {status === "REJECTED" && <div className="flex gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800"><XCircle size={18} className="mt-0.5 shrink-0" /><div><b>Payment proof rejected.</b> {d.payment.rejectionReason}<br />Please pay again if needed and upload a correct proof below.</div></div>}
      <div className="grid gap-5 md:grid-cols-[260px_1fr]">
        <div className="rounded-2xl border bg-white p-3 text-center">
          {d.hasQr ? <BlobImg path="/student/flow/payment/qr" alt="Payment QR code" className="mx-auto aspect-square w-full max-w-[240px] object-contain" /> : <p className="p-8 text-sm text-slate-500">The Admin has not uploaded the payment QR yet. Please contact support.</p>}
          {d.payeeName && <p className="mt-2 text-sm font-semibold">{d.payeeName}</p>}
          {d.upiId && <p className="font-mono text-xs text-slate-500">{d.upiId}</p>}
        </div>
        <div className="space-y-3">
          <div className="rounded-xl bg-brand-soft p-4"><p className="text-sm text-slate-600">Registration fee</p><p className="text-3xl font-extrabold text-brand">{inr(d.fee?.amount)}</p></div>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">{String(d.instructions ?? "").split("\n").filter(Boolean).map((l: string, i: number) => <li key={i}>{l.replace(/^\d+[.)]\s*/, "")}</li>)}</ol>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="utr">Transaction / UTR number *</label><input id="utr" className="input font-mono" value={utr} onChange={(e) => setUtr(e.target.value.replace(/\s/g, ""))} maxLength={30} placeholder="e.g. 412345678901" /></div>
        <div><label className="label">Payment screenshot *</label>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
          <button type="button" className="btn-secondary w-full justify-start" onClick={() => input.current?.click()}><Upload size={16} /><span className="truncate">{file ? file.name : "Choose screenshot"}</span></button></div>
      </div>
      <p className="text-xs text-slate-500">A screenshot alone is not proof of payment; the Admin matches it with the bank credit before confirming.</p>
      {missing.length > 0 && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">Please complete before paying: {missing.join(", ")}.</div>}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />I confirm the details are correct and I accept the terms and refund policy.</label>
      <button className="btn-primary" disabled={busy || !agree || !file || utr.trim().length < 6 || missing.length > 0 || !d.hasQr} onClick={submit}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Submit payment proof</button>
    </div>
  );
}
