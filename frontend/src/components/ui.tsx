import { useEffect, useState, type ReactNode } from "react";
import { CountUp } from "./motion";
import { getCache } from "@/lib/api";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Search, X, Loader2, Inbox } from "lucide-react";
import { toneClass, title as nice } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { api, qs } from "@/lib/api";

export const Badge = ({ status, label }: { status: string; label?: string }) => (
  <span className={`badge ${toneClass(status)}`}>{label ?? nice(status)}</span>
);

export const Skeleton = ({ className = "h-5 w-full" }: { className?: string }) => <div className={`skeleton ${className}`} />;

export function Spinner() {
  return <Loader2 className="h-5 w-5 animate-spin text-brand" aria-label="Loading" />;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="page-head mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 lg:text-[26px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export function Empty({ text = "Nothing here yet.", children }: { text?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-slate-400">
      <Inbox className="h-8 w-8" />
      <p className="text-sm">{text}</p>
      {children}
    </div>
  );
}

export function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      {message} {retry && <button onClick={retry} className="ml-2 font-semibold underline">Retry</button>}
    </div>
  );
}

export function StatCard({ label, value, icon, hint, loading }: { label: string; value: ReactNode; icon?: ReactNode; hint?: string; loading?: boolean }) {
  return (
    <motion.div whileHover={{ y: -3 }} className="card stat p-5 hover:shadow-lg">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        {icon && <span className="stat-icon rounded-xl p-2.5">{icon}</span>}
      </div>
      {loading ? <Skeleton className="mt-2 h-8 w-24" /> : <p className="mt-3 text-3xl font-extrabold text-slate-900">{typeof value === "number" || (typeof value === "string" && /^[\d,]+$/.test(value)) ? <CountUp to={Number(String(value).replace(/,/g, ""))} /> : value}</p>}
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </motion.div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose(): void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    document.body.style.overflow = "hidden"; // background must not scroll behind the dialog
    return () => { window.removeEventListener("keydown", h); document.body.style.overflow = ""; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-[2px] sm:items-center sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div role="dialog" aria-modal="true" aria-label={title} initial={{ y: 40, opacity: 0, scale: 0.98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ type: "spring", damping: 26, stiffness: 320 }}
            className={`card max-h-[92dvh] w-full overflow-y-auto rounded-b-none px-4 pb-6 sm:rounded-b-2xl sm:px-6 ${wide ? "max-w-3xl" : "max-w-lg"}`}>
            <div className="sticky top-0 z-10 -mx-4 mb-4 flex items-center justify-between border-b bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
              <h2 className="text-lg font-bold">{title}</h2>
              <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Field({ label, error, children, hint }: { label: string; error?: string; children: ReactNode; hint?: string }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  );
}

export function Confirm({ open, onClose, onConfirm, title, text, danger, busy, children }: { open: boolean; onClose(): void; onConfirm(): void; title: string; text?: string; danger?: boolean; busy?: boolean; children?: ReactNode }) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {text && <p className="text-sm text-slate-600">{text}</p>}
      {children}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className={danger ? "btn-danger" : "btn-primary"} disabled={busy} onClick={onConfirm}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Confirm</button>
      </div>
    </Modal>
  );
}

/* ───────────── Server-paginated table ───────────── */

export interface Column<T> { key: string; header: string; render?: (row: T) => ReactNode; className?: string }
interface Page<T> { items: T[]; total: number; page: number; pageSize: number; totalPages: number }

export function DataTable<T extends { id: string | number }>({
  endpoint, columns, filters, search = true, searchPlaceholder = "Search…", refreshKey, onRow, toolbar, extraParams,
}: {
  endpoint: string; columns: Column<T>[]; filters?: { key: string; label: string; options: [string, string][] }[];
  search?: boolean; searchPlaceholder?: string; refreshKey?: unknown; onRow?: (r: T) => void; toolbar?: ReactNode; extraParams?: Record<string, unknown>;
}) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [f, setF] = useState<Record<string, string>>({});
  const extra = JSON.stringify(extraParams ?? {});
  const first = getCache.get(endpoint + qs({ page: 1, pageSize: 20, ...extraParams })) as Page<T> | undefined; // instant paint from cache
  const [data, setData] = useState<Page<T> | null>(first ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(!first);

  useEffect(() => { setPage(1); }, [dq, f, extra]);
  useEffect(() => {
    let live = true;
    const url = endpoint + qs({ page, pageSize: 20, q: dq, ...f, ...extraParams });
    const hit = getCache.get(url) as Page<T> | undefined;
    if (hit) { setData(hit); setLoading(false); } else setLoading(true);
    api.get<Page<T>>(url)
      .then((d) => { if (live) { setData(d); setErr(null); } })
      .catch((e) => live && setErr(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, page, dq, f, extra, refreshKey]);

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        {search && (
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder={searchPlaceholder} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          </div>
        )}
        {filters?.map((fl) => (
          <select key={fl.key} className="input w-auto" aria-label={fl.label} value={f[fl.key] ?? ""} onChange={(e) => setF((x) => ({ ...x, [fl.key]: e.target.value }))}>
            <option value="">{fl.label}: All</option>
            {fl.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        ))}
        {toolbar}
      </div>
      {err ? <div className="p-4"><ErrorBox message={err} /></div> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead className="bg-slate-50"><tr>{columns.map((c) => <th key={c.key} className="th">{c.header}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !data ? Array.from({ length: 5 }).map((_, i) => <tr key={i}>{columns.map((c) => <td key={c.key} className="td"><Skeleton /></td>)}</tr>) :
                data?.items.map((row) => (
                  <tr key={row.id} className={onRow ? "cursor-pointer hover:bg-slate-50" : ""} onClick={() => onRow?.(row)}>
                    {columns.map((c) => <td key={c.key} className={`td ${c.className ?? ""}`}>{c.render ? c.render(row) : String((row as any)[c.key] ?? "—")}</td>)}
                  </tr>
                ))}
            </tbody>
          </table>
          {data && data.items.length === 0 && <Empty text="No records match your filters." />}
        </div>
      )}
      {data && data.total > 0 && (
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
          <span>{data.total.toLocaleString("en-IN")} records · page {data.page} of {data.totalPages}</span>
          <div className="flex gap-1">
            <button className="btn-secondary px-2 py-1" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
            <button className="btn-secondary px-2 py-1" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </div>
  );
}

export const DemoTag = ({ show }: { show?: boolean }) => show ? <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">DEMO</span> : null;
