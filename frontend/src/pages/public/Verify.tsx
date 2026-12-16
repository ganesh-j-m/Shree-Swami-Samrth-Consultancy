import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, ShieldAlert, Search } from "lucide-react";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { useTitle } from "@/lib/hooks";

export default function Verify() {
  useTitle("Verify certificate");
  const { code } = useParams();
  const nav = useNavigate();
  const [input, setInput] = useState(code ?? "");
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check(c: string) {
    setBusy(true); setErr(null); setRes(null);
    try { setRes(await api.get("/public/verify/" + encodeURIComponent(c.trim()))); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  useEffect(() => { if (code) check(code); }, [code]);

  return (
    <div className="mx-auto max-w-xl px-4 py-14">
      <h1 className="text-3xl font-bold text-navy">Verify a certificate</h1>
      <p className="mt-2 text-sm text-slate-500">Enter the certificate number printed on the certificate, or scan its QR code.</p>
      <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (input.trim()) nav("/verify/" + encodeURIComponent(input.trim())); }}>
        <input className="input" placeholder="SSC-CERT-2026-000001" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Certificate number" />
        <button className="btn-primary" disabled={busy}><Search size={16} />Verify</button>
      </form>
      {err && <p className="err mt-4">{err}</p>}
      {res && (res.valid ? (
        <div className="card mt-6 border-emerald-200 p-6">
          <div className="flex items-center gap-2 text-emerald-700"><CheckCircle2 /><b>Valid registration certificate</b></div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <dt className="text-slate-500">Student</dt><dd className="font-semibold">{res.studentName}</dd>
            <dt className="text-slate-500">Registration ID</dt><dd>{res.registrationId}</dd>
            <dt className="text-slate-500">Certificate no.</dt><dd>{res.certificateNo}</dd>
            <dt className="text-slate-500">Issued by</dt><dd>{res.consultancyName}</dd>
            <dt className="text-slate-500">Issued on</dt><dd>{date(res.issuedOn)}</dd>
          </dl>
          <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">This confirms registration with the consultancy only. It is not a government certificate and not a scholarship award.</p>
        </div>
      ) : (
        <div className="card mt-6 border-red-200 p-6"><div className="flex items-center gap-2 text-red-700"><ShieldAlert /><b>Not valid</b></div><p className="mt-2 text-sm text-slate-600">{res.message ?? "No active certificate matches this number. It may be mistyped, revoked or refunded."}</p></div>
      ))}
    </div>
  );
}
