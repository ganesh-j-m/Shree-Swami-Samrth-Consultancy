import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { Link } from "react-router-dom";

/** In-app notifications with live updates via Server-Sent Events (falls back to polling if SSE drops). */
export function NotificationBell({ to }: { to: string }) {
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = () => api.get("/notifications?pageSize=6").then((d) => { setItems(d.items); setUnread(d.unread); }).catch(() => {});
  useEffect(() => {
    load();
    let es: EventSource | null = null;
    try { es = new EventSource("/api/notifications/stream"); es.onmessage = () => load(); } catch { /* polling below */ }
    const poll = setInterval(load, 60000);
    return () => { es?.close(); clearInterval(poll); };
  }, []);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost relative p-2" onClick={() => setOpen(!open)} aria-label={`Notifications, ${unread} unread`}>
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="card absolute right-0 z-40 mt-2 w-80 max-w-[90vw] overflow-hidden">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            <button className="text-xs font-semibold text-brand" onClick={() => api.post("/notifications/read-all").then(load)}>Mark all read</button>
          </div>
          <ul className="max-h-80 divide-y overflow-y-auto">
            {items.length === 0 && <li className="p-4 text-center text-sm text-slate-400">No notifications</li>}
            {items.map((n) => (
              <li key={n.id} className={`px-4 py-3 text-sm ${n.readAt ? "" : "bg-brand-soft/60"}`}>
                <p className="font-semibold">{n.title}</p>
                <p className="line-clamp-2 text-slate-600">{n.message}</p>
                <p className="mt-1 text-xs text-slate-400">{dateTime(n.createdAt)}</p>
              </li>
            ))}
          </ul>
          <Link to={to} onClick={() => setOpen(false)} className="block border-t px-4 py-2.5 text-center text-sm font-semibold text-brand">View all</Link>
        </div>
      )}
    </div>
  );
}
