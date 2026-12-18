import { useState } from "react";
import { Megaphone, Plus, Users, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { dateTime } from "@/lib/format";
import { Badge, Empty, Field, Modal, PageHeader } from "@/components/ui";

const CATS = ["PRIVATE", "COLLEGE", "CORPORATE", "GOVERNMENT", "NGO"];
const empty = { title: "", message: "", priority: "NORMAL", requiresAction: false, deadline: "", publishAt: "", actionLink: "", allColleges: false, collegeIds: [] as number[], allStudents: false, studentCollegeIds: [] as number[], categories: [] as string[], studentIds: "" };

export default function AnnouncementsAdmin() {
  useTitle("Messages & reminders");
  const t = useToast();
  const { data, reload, loading } = useFetch<any>("/admin/announcements?pageSize=30");
  const { data: ref } = useFetch<any>("/public/reference");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<any>(empty);
  const [detail, setDetail] = useState<any>(null);
  const colleges: any[] = ref?.colleges ?? [];
  const toggle = (k: string, v: any) => setF((s: any) => ({ ...s, [k]: s[k].includes(v) ? s[k].filter((x: any) => x !== v) : [...s[k], v] }));
  const audience = () => ({
    ...(f.allColleges ? { allColleges: true } : f.collegeIds.length ? { collegeIds: f.collegeIds } : {}), ...(f.allStudents ? { allStudents: true } : {}),
    ...(f.studentCollegeIds.length ? { studentCollegeIds: f.studentCollegeIds } : {}), ...(f.categories.length ? { categories: f.categories } : {}),
    ...(f.studentIds.trim() ? { studentIds: f.studentIds.split(/[\s,]+/).filter(Boolean) } : {}),
  });
  const send = async () => {
    try {
      const r = await api.post("/admin/announcements", { title: f.title, message: f.message, priority: f.priority, requiresAction: f.requiresAction, deadline: f.deadline ? new Date(f.deadline).toISOString() : null, publishAt: f.publishAt ? new Date(f.publishAt).toISOString() : undefined, actionLink: f.actionLink || "", audience: audience() });
      t.ok(`Sent to ${r.recipients} people (${r.colleges} college users, ${r.students} students)`); setOpen(false); setF(empty); reload();
    } catch (e) { t.err(e); }
  };
  const close = async (id: string) => { try { await api.post(`/admin/announcements/${id}/close`); reload(); } catch (e) { t.err(e); } };
  const runNow = async () => { try { const r = await api.post("/admin/announcements/run-reminders"); t.ok(`Reminders sent: ${r.reminded}`); } catch (e) { t.err(e); } };
  const noAud = !f.allColleges && !f.collegeIds.length && !f.allStudents && !f.studentCollegeIds.length && !f.categories.length && !f.studentIds.trim();
  return (
    <>
      <PageHeader title="Messages & reminders" subtitle="Send highlighted messages to colleges or students. Action-required messages stay visible until completed or closed by you; reminders go out automatically." actions={<div className="flex gap-2"><button className="btn-secondary" onClick={runNow}>Run reminders now</button><button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} />New message</button></div>} />
      <div className="card divide-y">
        {loading && <div className="skeleton m-4 h-16" />}{data?.items?.length === 0 && <Empty text="No messages sent yet." />}
        {data?.items?.map((a: any) => (
          <div key={a.id} className="flex flex-wrap items-center gap-3 p-4">
            <Megaphone className={a.priority === "URGENT" ? "text-red-600" : "text-brand"} />
            <div className="min-w-[220px] flex-1"><p className="mr font-semibold">{a.title}</p><p className="text-xs text-slate-400">{dateTime(a.publishAt)}{a.deadline && ` · deadline ${dateTime(a.deadline)}`} · {a.priority}{a.requiresAction && " · action required"}</p></div>
            <Badge status={a.status === "LIVE" ? "ACTIVE" : a.status === "SCHEDULED" ? "UPCOMING" : "CLOSED"} label={a.status.toLowerCase()} />
            <span className="text-xs text-slate-500">{a.recipients} sent · {a.read} read{a.requiresAction && ` · ${a.completed} done`}</span>
            <button className="btn-secondary px-3 py-1.5" onClick={async () => setDetail({ a, rows: await api.get(`/admin/announcements/${a.id}/recipients`) })}><Users size={14} />Who</button>
            {!a.closedAt && <button className="btn-secondary px-3 py-1.5 text-red-600" onClick={() => close(a.id)}><XCircle size={14} />Close</button>}
          </div>))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="New message" wide>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="md:col-span-2"><Field label="Title *"><input className="input mr" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={150} /></Field></div>
          <div className="md:col-span-2"><Field label="Message * (Marathi and English supported)"><textarea className="input mr" rows={5} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field></div>
          <Field label="Priority"><select className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{["LOW", "NORMAL", "HIGH", "URGENT"].map((p) => <option key={p}>{p}</option>)}</select></Field>
          <Field label="Publish date (blank = now)"><input className="input" type="datetime-local" value={f.publishAt} onChange={(e) => setF({ ...f, publishAt: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={f.requiresAction} onChange={(e) => setF({ ...f, requiresAction: e.target.checked })} />Action required – stays highlighted until the person marks it done or I close it</label>
          <Field label={`Deadline${f.requiresAction ? " *" : ""}`}><input className="input" type="datetime-local" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></Field>
          <Field label="Action link (optional)" hint="e.g. /student/application or /college/receipts"><input className="input" value={f.actionLink} onChange={(e) => setF({ ...f, actionLink: e.target.value })} /></Field>
          <div className="rounded-xl border p-3 md:col-span-2"><p className="label">Audience</p>
            <div className="mb-2 flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={f.allColleges} onChange={(e) => setF({ ...f, allColleges: e.target.checked })} />All colleges</label><label className="flex items-center gap-2"><input type="checkbox" checked={f.allStudents} onChange={(e) => setF({ ...f, allStudents: e.target.checked })} />All students</label></div>
            <p className="text-xs font-semibold text-slate-500">Selected colleges (staff)</p><div className="mb-2 flex flex-wrap gap-1">{colleges.map((c) => <button type="button" key={c.id} disabled={f.allColleges} onClick={() => toggle("collegeIds", c.id)} className={`rounded-full px-2.5 py-1 text-xs ${f.collegeIds.includes(c.id) ? "bg-brand text-white" : "bg-slate-100"}`}>{c.name}</button>)}</div>
            <p className="text-xs font-semibold text-slate-500">Students of selected colleges</p><div className="mb-2 flex flex-wrap gap-1">{colleges.map((c) => <button type="button" key={c.id} disabled={f.allStudents} onClick={() => toggle("studentCollegeIds", c.id)} className={`rounded-full px-2.5 py-1 text-xs ${f.studentCollegeIds.includes(c.id) ? "bg-brand text-white" : "bg-slate-100"}`}>{c.name}</button>)}</div>
            <p className="text-xs font-semibold text-slate-500">Scholarship categories</p><div className="mb-2 flex flex-wrap gap-1">{CATS.map((c) => <button type="button" key={c} onClick={() => toggle("categories", c)} className={`rounded-full px-2.5 py-1 text-xs ${f.categories.includes(c) ? "bg-brand text-white" : "bg-slate-100"}`}>{c}</button>)}</div>
            <Field label="Selected students (student IDs, comma or space separated)"><input className="input font-mono text-xs" value={f.studentIds} onChange={(e) => setF({ ...f, studentIds: e.target.value })} placeholder="Copy IDs from the student's page URL" /></Field>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2"><button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary" disabled={f.title.trim().length < 3 || f.message.trim().length < 3 || noAud || (f.requiresAction && !f.deadline)} onClick={send}>Send</button></div>
      </Modal>
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.a.title ?? ""}>
        <div className="max-h-96 overflow-auto"><table className="w-full text-sm"><tbody>{detail?.rows.map((r: any, i: number) => <tr key={i} className="border-b"><td className="py-1.5">{r.name}</td><td className="text-xs text-slate-400">{r.role}</td><td><Badge status={r.state === "COMPLETED" ? "VERIFIED" : r.state === "OVERDUE" ? "REJECTED" : r.state === "PENDING" || r.state === "UNREAD" ? "PENDING" : "DRAFT"} label={r.state.toLowerCase()} /></td></tr>)}</tbody></table></div>
      </Modal>
    </>
  );
}
