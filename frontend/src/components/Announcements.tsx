import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BellRing, CheckCircle2, Clock, ExternalLink, Megaphone } from "lucide-react";
import { api } from "@/lib/api";
import { useFetch } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { dateTime } from "@/lib/format";

const STATE: Record<string, { label: string; cls: string }> = {
  UNREAD: { label: "Unread", cls: "bg-sky-100 text-sky-800" }, READ: { label: "Read", cls: "bg-slate-100 text-slate-600" },
  PENDING: { label: "Action pending", cls: "bg-amber-100 text-amber-800" }, OVERDUE: { label: "Overdue", cls: "bg-red-100 text-red-700" },
  COMPLETED: { label: "Completed", cls: "bg-emerald-100 text-emerald-700" }, CLOSED: { label: "Closed by Admin", cls: "bg-slate-200 text-slate-600" },
};
const PRI: Record<string, string> = { URGENT: "border-red-400 bg-red-50", HIGH: "border-amber-400 bg-amber-50", NORMAL: "border-slate-200 bg-white", LOW: "border-slate-200 bg-white" };

export function useAnnouncements() { return useFetch<any>("/announcements"); }

export function Announcements({ limit, title = "Messages from the Admin" }: { limit?: number; title?: string }) {
  const t = useToast();
  const { data, reload, loading } = useAnnouncements();
  const [open, setOpen] = useState<string | null>(null);
  const items: any[] = (data?.items ?? []).filter((i: any) => !limit || !["COMPLETED", "CLOSED", "READ"].includes(i.state)).slice(0, limit ?? 500);
  const act = async (id: string, what: "read" | "complete") => { try { await api.post(`/announcements/${id}/${what}`); await reload(); } catch (e) { t.err(e); } };
  const c = data?.counts;
  if (!loading && limit && items.length === 0) return null;
  return (
    <section className="card mb-6 p-4" aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center gap-2"><Megaphone className="text-brand" size={20} /><h2 className="font-bold">{title}</h2>
        {c && <div className="flex flex-wrap gap-1 text-xs font-semibold">{c.unread > 0 && <span className="rounded-full bg-sky-600 px-2 py-0.5 text-white">{c.unread} unread</span>}{c.pending > 0 && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-white">{c.pending} action pending</span>}{c.overdue > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-white">{c.overdue} overdue</span>}</div>}
        {limit && <Link className="ml-auto text-sm font-semibold text-brand" to="messages">View all →</Link>}</div>
      {loading && <div className="skeleton h-16" />}
      {!loading && items.length === 0 && <p className="text-sm text-slate-500">No messages yet.</p>}
      <ul className="space-y-3">{items.map((i) => {
        const st = STATE[i.state] ?? STATE.READ, expanded = open === i.id || !!limit;
        return (
          <li key={i.id} className={`rounded-xl border-2 p-4 ${PRI[i.priority] ?? PRI.NORMAL} ${i.state === "OVERDUE" ? "!border-red-500" : ""}`}>
            <div className="flex flex-wrap items-center gap-2">
              {i.state === "OVERDUE" ? <AlertTriangle size={18} className="text-red-600" /> : i.requiresAction ? <BellRing size={18} className="text-amber-600" /> : <Megaphone size={18} className="text-slate-400" />}
              <button className="mr min-w-0 flex-1 text-left text-base font-bold" onClick={() => { setOpen(open === i.id ? null : i.id); if (!i.readAt) act(i.id, "read"); }}>{i.title}</button>
              <span className={`badge ${st.cls}`}>{st.label}</span>{(i.priority === "URGENT" || i.priority === "HIGH") && <span className="badge bg-red-600 text-white">{i.priority}</span>}
            </div>
            {expanded && <p className="msg-body mr mt-2 text-slate-700">{i.message}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500"><span>{dateTime(i.publishAt)}</span>{i.deadline && <span className={`flex items-center gap-1 ${i.state === "OVERDUE" ? "font-bold text-red-600" : ""}`}><Clock size={12} />Deadline {dateTime(i.deadline)}</span>}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {i.actionLink && (i.actionLink.startsWith("/") ? <Link to={i.actionLink} className="btn-secondary px-3 py-1.5" onClick={() => !i.readAt && act(i.id, "read")}>Open <ExternalLink size={14} /></Link> : <a href={i.actionLink} target="_blank" rel="noopener noreferrer" className="btn-secondary px-3 py-1.5">Open <ExternalLink size={14} /></a>)}
              {i.requiresAction && !i.completedAt && i.state !== "CLOSED" && <button className="btn-primary px-3 py-1.5" onClick={() => act(i.id, "complete")}><CheckCircle2 size={14} />Mark as done</button>}
              {!i.readAt && !i.requiresAction && <button className="btn-ghost px-3 py-1.5" onClick={() => act(i.id, "read")}>Mark as read</button>}
            </div>
          </li>);
      })}</ul>
    </section>
  );
}
