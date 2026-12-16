import { useState } from "react";
import { BellRing, Send } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useDebounced, useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { dateTime } from "@/lib/format";
import { Field, PageHeader } from "@/components/ui";

export default function Notify() {
  useTitle("Notifications");
  const t = useToast();
  const { data: ref } = useFetch<any>("/public/reference");
  const { data: hist, reload } = useFetch<any>("/admin/notifications/history");
  const [f, setF] = useState<any>({ audience: "REGISTERED", type: "ANNOUNCEMENT", title: "", message: "", collegeId: "" });
  const [picked, setPicked] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const { data: found } = useFetch<any>(f.audience === "SELECTED" && dq.length >= 2 ? `/admin/students${qs({ q: dq, pageSize: 6 })}` : null, [dq]);
  const [busy, setBusy] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const body: any = { audience: f.audience, type: f.type, title: f.title, message: f.message };
      if (f.audience === "COLLEGE") body.collegeId = Number(f.collegeId);
      if (f.audience === "SELECTED") body.studentIds = picked.map((p) => p.id);
      const r = await api.post("/admin/notifications/send", body);
      t.ok(`Sent to ${r.recipients ?? r.count ?? "selected"} student(s)`); setF({ ...f, title: "", message: "" }); setPicked([]); reload();
    } catch (er) { t.err(er); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHeader title="Send notifications" subtitle="In-app always; email / SMS / WhatsApp only where configured and enabled." actions={<button className="btn-secondary" onClick={() => api.post("/admin/notifications/deadline-alerts", { withinDays: 7 }).then((r) => { t.ok(`Deadline alerts sent (${r.sent ?? r.notified ?? 0})`); reload(); }).catch(t.err)}><BellRing size={16} />Send 7-day deadline alerts</button>} />
      <div className="grid gap-6 lg:grid-cols-5">
        <form onSubmit={send} className="card space-y-3 p-5 lg:col-span-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Audience"><select className="input" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="ALL">All students</option><option value="REGISTERED">Registered students</option><option value="COLLEGE">A college</option><option value="SELECTED">Selected students</option></select></Field>
            <Field label="Type"><select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="ANNOUNCEMENT">Announcement</option><option value="DOCUMENTS_REQUIRED">Documents required</option><option value="DEADLINE_ALERT">Deadline alert</option><option value="CERTIFICATE_READY">Certificate ready</option></select></Field>
          </div>
          {f.audience === "COLLEGE" && <Field label="College"><select className="input" required value={f.collegeId} onChange={(e) => setF({ ...f, collegeId: e.target.value })}><option value="">Select…</option>{ref?.colleges.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
          {f.audience === "SELECTED" && <div><Field label="Find students"><input className="input" placeholder="Type a name, mobile or PRN" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
            {found?.items?.map((s: any) => !picked.some((p) => p.id === s.id) && <button type="button" key={s.id} className="mt-1 block w-full rounded-lg border px-3 py-1.5 text-left text-sm hover:bg-slate-50" onClick={() => setPicked([...picked, s])}>+ {s.profile?.fullName}</button>)}
            <div className="mt-2 flex flex-wrap gap-1">{picked.map((p) => <span key={p.id} className="badge bg-brand-soft text-brand">{p.profile?.fullName}<button type="button" className="ml-1" aria-label="Remove" onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}>×</button></span>)}</div></div>}
          <Field label="Title"><input className="input" required minLength={3} maxLength={150} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Message"><textarea className="input" rows={4} required minLength={3} maxLength={1500} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
          <button className="btn-primary" disabled={busy}><Send size={16} />Send notification</button>
        </form>
        <div className="space-y-4 lg:col-span-2">
          <div className="card p-5"><h3 className="mb-2 font-bold">Delivery (last 30 days)</h3>{hist?.delivery30d?.length ? <ul className="space-y-1 text-sm">{hist.delivery30d.map((d: any) => <li key={d.channel + d.status} className="flex justify-between"><span>{d.channel} · {d.status}</span><b>{d.count}</b></li>)}</ul> : <p className="text-sm text-slate-400">Nothing sent yet.</p>}<p className="mt-2 text-xs text-slate-400">SKIPPED = that channel isn't configured (see Settings → Integrations).</p></div>
          <div className="card p-5"><h3 className="mb-2 font-bold">Recent broadcasts</h3><ul className="space-y-2 text-sm">{hist?.items?.map((h: any) => <li key={h.id}><p className="font-semibold">{h.details?.title ?? h.action}</p><p className="text-xs text-slate-400">{dateTime(h.createdAt)} · {h.user?.fullName ?? h.user?.loginId}</p></li>)}</ul></div>
        </div>
      </div>
    </>
  );
}
