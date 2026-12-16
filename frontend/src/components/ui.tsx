
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Loader2,
  Inbox,
  RefreshCw,
} from "lucide-react";
import { toneClass, title as nice } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { api, qs } from "@/lib/api";

export const Badge = ({
  status,
  label,
}: {
  status: string;
  label?: string;
}) => (
  <span className={`badge ${toneClass(status)}`}>
    {label ?? nice(status)}
  </span>
);

export const Skeleton = ({
  className = "h-5 w-full",
}: {
  className?: string;
}) => <div className={`skeleton ${className}`} />;

export function Spinner() {
  return (
    <Loader2
      className="h-5 w-5 animate-spin text-brand"
      aria-label="Loading"
    />
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="mb-6 flex flex-wrap items-end justify-between gap-3"
    >
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {subtitle && (
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </motion.div>
  );
}

export function Empty({
  text = "Nothing here yet.",
  children,
}: {
  text?: string;
  children?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center gap-2 py-12 text-center text-slate-400"
    >
      <Inbox className="h-8 w-8" />
      <p className="text-sm">{text}</p>
      {children}
    </motion.div>
  );
}

export function ErrorBox({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
      role="alert"
    >
      <span>{message}</span>
      {retry && (
        <button
          onClick={retry}
          className="inline-flex items-center gap-1 font-semibold underline"
        >
          <RefreshCw size={14} />
          Retry
        </button>
      )}
    </motion.div>
  );
}

export function StatCard({
  label,
  value,
  icon,
  hint,
  loading,
}: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  hint?: string;
  loading?: boolean;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -3 }}
      transition={{ duration: 0.2 }}
      className="card p-4 transition-shadow hover:shadow-md"
    >
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {label}
        </p>
        {icon && (
          <span className="rounded-lg bg-brand-soft p-2 text-brand">
            {icon}
          </span>
        )}
      </div>

      {loading ? (
        <Skeleton className="mt-2 h-8 w-24" />
      ) : (
        <p className="mt-2 text-2xl font-bold text-slate-900">{value}</p>
      )}

      {hint && (
        <p className="mt-1 text-xs text-slate-400">{hint}</p>
      )}
    </motion.div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;

    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2 }}
            className={`card max-h-[90vh] w-full overflow-y-auto p-6 ${wide ? "max-w-3xl" : "max-w-lg"
              }`}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">{title}</h2>
              <button
                onClick={onClose}
                aria-label="Close"
                className="rounded-lg p-1 transition-colors hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Field({
  label,
  error,
  children,
  hint,
}: {
  label: string;
  error?: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {hint && !error && (
        <p className="mt-1 text-xs text-slate-400">{hint}</p>
      )}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Confirm({
  open,
  onClose,
  onConfirm,
  title,
  text,
  danger,
  busy,
  children,
}: {
  open: boolean;
  onClose(): void;
  onConfirm(): void;
  title: string;
  text?: string;
  danger?: boolean;
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {text && <p className="text-sm text-slate-600">{text}</p>}
      {children}
      <div className="mt-5 flex justify-end gap-2">
        <button
          className="btn-secondary"
          onClick={onClose}
          disabled={busy}
        >
          Cancel
        </button>
        <button
          className={danger ? "btn-danger" : "btn-primary"}
          disabled={busy}
          onClick={onConfirm}
        >
          {busy && <Loader2 className="mr-1 inline h-4 w-4 animate-spin" />}
          Confirm
        </button>
      </div>
    </Modal>
  );
}

/* Server-paginated table */

export interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  className?: string;
}

interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function DataTable<T extends { id: string | number }>({
  endpoint,
  columns,
  filters,
  search = true,
  searchPlaceholder = "Search…",
  refreshKey,
  onRow,
  toolbar,
  extraParams,
}: {
  endpoint: string;
  columns: Column<T>[];
  filters?: {
    key: string;
    label: string;
    options: [string, string][];
  }[];
  search?: boolean;
  searchPlaceholder?: string;
  refreshKey?: unknown;
  onRow?: (r: T) => void;
  toolbar?: ReactNode;
  extraParams?: Record<string, unknown>;
}) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);

  const [f, setF] = useState<Record<string, string>>({});
  const [data, setData] = useState<Page<T> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const requestId = useRef(0);
  const extra = JSON.stringify(extraParams ?? {});

  useEffect(() => {
    setPage(1);
  }, [dq, f, extra]);

  useEffect(() => {
    let live = true;
    const currentRequest = ++requestId.current;

    const load = async () => {
      setLoading(true);
      setErr(null);

      try {
        const params = {
          page,
          pageSize: 20,
          q: search ? dq : "",
          ...f,
          ...extraParams,
        };

        const result = await api.get<Page<T>>(
          endpoint + qs(params)
        );

        if (live && currentRequest === requestId.current) {
          setData(result);
        }
      } catch (error) {
        if (live && currentRequest === requestId.current) {
          setErr(
            error instanceof Error
              ? error.message
              : "Failed to load records"
          );
        }
      } finally {
        if (live && currentRequest === requestId.current) {
          setLoading(false);
        }
      }
    };

    load();

    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, page, dq, f, extra, refreshKey]);

  const retry = () => {
    setErr(null);
    setLoading(true);
    requestId.current += 1;

    const params = {
      page,
      pageSize: 20,
      q: search ? dq : "",
      ...f,
      ...extraParams,
    };

    const currentRequest = requestId.current;

    api
      .get<Page<T>>(endpoint + qs(params))
      .then((result) => {
        if (currentRequest === requestId.current) {
          setData(result);
          setErr(null);
        }
      })
      .catch((error) => {
        if (currentRequest === requestId.current) {
          setErr(
            error instanceof Error
              ? error.message
              : "Failed to load records"
          );
        }
      })
      .finally(() => {
        if (currentRequest === requestId.current) {
          setLoading(false);
        }
      });
  };

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        {search && (
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-9"
              placeholder={searchPlaceholder}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search"
            />
          </div>
        )}

        {filters?.map((filter) => (
          <select
            key={filter.key}
            className="input w-auto"
            aria-label={filter.label}
            value={f[filter.key] ?? ""}
            onChange={(e) =>
              setF((current) => ({
                ...current,
                [filter.key]: e.target.value,
              }))
            }
          >
            <option value="">{filter.label}: All</option>
            {filter.options.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        ))}

        {toolbar}
      </div>

      {err ? (
        <div className="p-4">
          <ErrorBox message={err} retry={retry} />
        </div>
      ) : (
        <div className="relative overflow-x-auto">
          {loading && data && (
            <div className="absolute right-3 top-3 z-10 rounded-full bg-white p-2 shadow">
              <Spinner />
            </div>
          )}

          <table className="w-full min-w-[640px]">
            <thead className="bg-slate-50">
              <tr>
                {columns.map((column) => (
                  <th key={column.key} className="th">
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {loading && !data
                ? Array.from({ length: 5 }).map((_, index) => (
                  <tr key={index}>
                    {columns.map((column) => (
                      <td key={column.key} className="td">
                        <Skeleton />
                      </td>
                    ))}
                  </tr>
                ))
                : data?.items.map((row) => (
                  <tr
                    key={row.id}
                    className={
                      onRow
                        ? "cursor-pointer transition-colors hover:bg-brand-soft/40"
                        : ""
                    }
                    onClick={() => onRow?.(row)}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={`td ${column.className ?? ""}`}
                      >
                        {column.render
                          ? column.render(row)
                          : String(
                            (row as any)[column.key] ?? "—"
                          )}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>

          {data && data.items.length === 0 && (
            <Empty text="No records match your filters." />
          )}
        </div>
      )}

      {data && data.total > 0 && (
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
          <span>
            {data.total.toLocaleString("en-IN")} records · page{" "}
            {data.page} of {data.totalPages}
          </span>

          <div className="flex gap-1">
            <button
              className="btn-secondary px-2 py-1"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => current - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <button
              className="btn-secondary px-2 py-1"
              disabled={page >= data.totalPages || loading}
              onClick={() => setPage((current) => current + 1)}
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export const DemoTag = ({ show }: { show?: boolean }) =>
  show ? (
    <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
      DEMO
    </span>
  ) : null;
