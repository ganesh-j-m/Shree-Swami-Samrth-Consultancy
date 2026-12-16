import { useState } from "react";
import { useFetch, useTitle } from "@/lib/hooks";
import { api } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { dateTime } from "@/lib/format";
import { Badge, Empty, ErrorBox, Modal, PageHeader, Skeleton } from "@/components/ui";

export function TicketThread({ id, base, onChange }: { id: string; base: string; onChange?: () => void }) {
  const { data, reload } = useFetch<any>(`${base}/${id}`);
  const [msg, setMsg] = useState("");
  const t = useToast();
  if (!data) return <Skeleton className="h-32" />;
  return (
    <div>
      <div className="max-h-80 space-y-3 overflow-y-auto">
        {data.messages.map((m: any) => <div key={m.id} className={`rounded-xl p-3 text-sm ${m.authorRole === "STUDENT" ? "bg-slate-100" : "bg-brand-soft"}`}><p className="text-xs font-semibold text-slate-500">{m.authorRole === "STUDENT" ? "Student" : "Support team"} · {dateTime(m.createdAt)}</p><p className="mt-1 whitespace-pre-line">{m.message}</p></div>)}
      </div>
      {data.status !== "CLOSED" && (
        <form className="mt-4 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (!msg.trim()) return; try { await api.post(`${base}/${id}/messages`, { message: msg }); setMsg(""); reload(); onChange?.(); } catch (er) { t.err(er); } }}>
          <input className="input" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Write a reply…" aria-label="Reply" /><button className="btn-primary">Send</button>
        </form>)}
    </div>
  );
}

export default function Support() {
  useTitle("Support");
  const t = useToast();
  const { data, loading, error, reload } = useFetch<any[]>("/student/tickets");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<any>(null);
  const [f, setF] = useState({ subject: "", message: "" });
  if (error) return <ErrorBox message={error} retry={reload} />;
  return (
    <>
      <PageHeader title="Help & support" subtitle="Ask us anything about your registration, payment or scholarships." actions={<button className="btn-primary" onClick={() => setOpen(true)}>New request</button>} />
      <div className="card divide-y">
        {loading ? <div className="p-4"><Skeleton /></div> : data?.length === 0 ? <Empty text="You have not raised any requests." /> : data?.map((x) => (
          <button key={x.id} onClick={() => setSel(x)} className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-slate-50"><div><p className="font-semibold">{x.subject}</p><p className="text-xs text-slate-400">{dateTime(x.updatedAt)} · {x._count.messages} messages</p></div><Badge status={x.status} /></button>))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="New support request">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await api.post("/student/tickets", f); t.ok("Request sent"); setOpen(false); setF({ subject: "", message: "" }); reload(); } catch (er) { t.err(er); } }}>
          <input className="input" placeholder="Subject" required minLength={4} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
          <textarea className="input" rows={5} placeholder="Describe your question" required minLength={5} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
          <button className="btn-primary w-full">Submit</button>
        </form>
      </Modal>
      <Modal open={!!sel} onClose={() => { setSel(null); reload(); }} title={sel?.subject ?? ""} wide>{sel && <TicketThread id={sel.id} base="/student/tickets" onChange={reload} />}</Modal>
    </>
  );
}
