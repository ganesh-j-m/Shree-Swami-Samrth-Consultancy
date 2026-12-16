import { useEffect, useState } from "react";
import { CheckCircle2, CircleSlash } from "lucide-react";
import { api } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { Field, PageHeader, Skeleton } from "@/components/ui";

const TABS = ["consultancy", "registrationFee", "notifications", "certificate", "website", "privacy", "academic years", "integrations"] as const;

export default function Settings() {
  useTitle("Settings");
  const t = useToast();
  const { data, loading, reload } = useFetch<any>("/admin/settings");
  const { data: years, reload: ry } = useFetch<any[]>("/admin/reference/academic-years");
  const [tab, setTab] = useState<string>("consultancy");
  const [v, setV] = useState<any>(null);
  const [y, setY] = useState({ label: "", startDate: "", endDate: "", isCurrent: false });
  useEffect(() => { if (data?.settings && (TABS as readonly string[]).includes(tab) && data.settings[tab]) setV(structuredClone(data.settings[tab])); }, [data, tab]);

  async function save() { try { await api.put(`/admin/settings/${tab}`, v); t.ok("Settings saved"); reload(); } catch (e) { t.err(e); } }
  const text = (path: string[], label: string, area = false, type = "text") => {
    const get = path.reduce((o, k) => o?.[k], v) ?? "";
    const setv = (val: any) => setV((cur: any) => { const n = structuredClone(cur); let o = n; path.slice(0, -1).forEach((k) => (o = o[k])); o[path[path.length - 1]] = type === "number" ? Number(val) : val; return n; });
    return <Field label={label}>{area ? <textarea className="input" rows={4} value={get} onChange={(e) => setv(e.target.value)} /> : <input className="input" type={type} value={get} onChange={(e) => setv(e.target.value)} />}</Field>;
  };
  const sys = data?.system;
  const Flag = ({ ok, label }: { ok: boolean; label: string }) => <li className="flex items-center gap-2 text-sm">{ok ? <CheckCircle2 size={16} className="text-emerald-600" /> : <CircleSlash size={16} className="text-slate-400" />}{label}</li>;

  return (
    <>
      <PageHeader title="System settings" subtitle="Only Super Admins can change these." />
      <div className="mb-4 flex flex-wrap gap-1">{TABS.map((x) => <button key={x} onClick={() => { setTab(x); setV(null); }} className={`rounded-lg px-3 py-1.5 text-sm font-semibold capitalize ${tab === x ? "bg-brand text-white" : "bg-white ring-1 ring-slate-200"}`}>{x.replace(/([A-Z])/g, " $1")}</button>)}</div>
      {loading ? <Skeleton className="h-48" /> : (
        <div className="card max-w-3xl space-y-4 p-6">
          {tab === "consultancy" && v && <>{text(["name"], "Consultancy name")}{text(["tagline"], "Tagline")}{text(["address"], "Address", true)}<div className="grid gap-3 sm:grid-cols-2">{text(["email"], "Email")}{text(["phone"], "Phone")}{text(["whatsapp"], "WhatsApp")}{text(["website"], "Website")}{text(["registrationNo"], "Registration no.")}</div><p className="label">Social links</p><div className="grid gap-3 sm:grid-cols-2">{["youtube", "instagram", "facebook"].map((k) => text(["social", k], k))}</div>
            <Field label="Logo (PNG/JPG, shown on website; certificates use the built-in emblem)"><input type="file" accept="image/png,image/jpeg" className="input" onChange={async (e) => { const fl = e.target.files?.[0]; if (!fl) return; const fd = new FormData(); fd.set("file", fl); try { await api.upload("/admin/settings/logo", fd); t.ok("Logo updated — refresh to see it"); } catch (er) { t.err(er); } }} /></Field></>}
          {tab === "registrationFee" && v && <>{text(["amount"], "Registration fee (₹)", false, "number")}{text(["description"], "Description shown on receipt")}<p className="text-xs text-slate-500">Changing the fee affects new payments only.</p></>}
          {tab === "notifications" && v && <>{[["emailEnabled", "Send email notifications"], ["smsEnabled", "Send SMS notifications"], ["whatsappEnabled", "Send WhatsApp notifications"]].map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!v[k]} onChange={(e) => setV({ ...v, [k]: e.target.checked })} />{l}</label>)}<p className="text-xs text-slate-500">A channel also needs provider credentials in the server .env (see Integrations). Without them messages are recorded as SKIPPED.</p></>}
          {tab === "certificate" && v && <>{text(["title"], "Certificate title")}{text(["signatoryName"], "Signatory name")}{text(["signatoryTitle"], "Signatory title")}{text(["footerNote"], "Extra footer note", true)}<p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">The statement that this is a consultancy registration only (not a government or scholarship certificate) is fixed and cannot be removed.</p></>}
          {tab === "website" && v && <>{text(["heroTitle"], "Hero headline")}{text(["heroSubtitle"], "Hero sub-text", true)}{text(["mission"], "Mission", true)}{text(["vision"], "Vision", true)}
            <p className="label">FAQ</p>{v.faq.map((q: any, i: number) => <div key={i} className="space-y-1 rounded-xl border p-3"><input className="input" placeholder="Question" value={q.q} onChange={(e) => { const n = structuredClone(v); n.faq[i].q = e.target.value; setV(n); }} /><textarea className="input" rows={2} placeholder="Answer" value={q.a} onChange={(e) => { const n = structuredClone(v); n.faq[i].a = e.target.value; setV(n); }} /><button className="text-xs text-red-600" onClick={() => setV({ ...v, faq: v.faq.filter((_: any, j: number) => j !== i) })}>Remove</button></div>)}<button className="btn-secondary" onClick={() => setV({ ...v, faq: [...v.faq, { q: "", a: "" }] })}>Add FAQ</button></>}
          {tab === "privacy" && v && <>{text(["privacyPolicy"], "Privacy policy", true)}{text(["terms"], "Terms & conditions", true)}{text(["refundPolicy"], "Refund policy", true)}</>}
          {(TABS as readonly string[]).slice(0, 6).includes(tab) && v && <button className="btn-primary" onClick={save}>Save settings</button>}

          {tab === "academic years" && <>
            <ul className="divide-y rounded-xl border">{years?.map((a) => <li key={a.id} className="flex items-center justify-between px-4 py-2 text-sm"><span className="font-semibold">{a.label}</span>{a.isCurrent ? <span className="badge bg-emerald-50 text-emerald-700">Current</span> : <button className="btn-secondary px-3 py-1" onClick={() => api.post(`/admin/reference/academic-years/${a.id}/current`).then(ry).catch(t.err)}>Make current</button>}</li>)}</ul>
            <form className="grid gap-3 sm:grid-cols-3" onSubmit={async (e) => { e.preventDefault(); try { await api.post("/admin/reference/academic-years", y); t.ok("Added"); ry(); } catch (er) { t.err(er); } }}>
              <Field label="Label (2027-28)"><input className="input" required pattern="\d{4}-\d{2}" value={y.label} onChange={(e) => setY({ ...y, label: e.target.value })} /></Field>
              <Field label="Start"><input className="input" type="date" required value={y.startDate} onChange={(e) => setY({ ...y, startDate: e.target.value })} /></Field>
              <Field label="End"><input className="input" type="date" required value={y.endDate} onChange={(e) => setY({ ...y, endDate: e.target.value })} /></Field>
              <button className="btn-primary sm:col-span-3">Add academic year</button></form></>}

          {tab === "integrations" && sys && <>
            <p className="text-sm text-slate-500">Read-only status. Secrets live in the server's environment variables, never in the browser or database.</p>
            <ul className="space-y-2"><Flag ok={sys.paymentMode === "razorpay" && sys.razorpayConfigured} label={`Payments: ${sys.paymentMode === "mock" ? "TEST MODE (built-in mock gateway — no real money)" : sys.razorpayConfigured ? "Razorpay live" : "Razorpay selected but keys missing"}`} />
              <Flag ok={sys.webhookConfigured} label="Razorpay webhook secret" /><Flag ok={sys.smtpConfigured} label="Email (SMTP)" /><Flag ok={sys.smsConfigured} label={`SMS / WhatsApp provider (${sys.smsProvider})`} /><Flag ok={sys.storageDriver === "cloudinary"} label={`File storage: ${sys.storageDriver}`} /></ul>
            <p className="text-xs text-slate-400">Environment: {sys.nodeEnv} · session {sys.sessionHours}h</p></>}
        </div>)}
    </>
  );
}
