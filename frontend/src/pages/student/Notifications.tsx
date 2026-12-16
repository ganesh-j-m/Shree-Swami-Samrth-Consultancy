import { useState } from "react";
import { useFetch, useTitle } from "@/lib/hooks";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { Empty, ErrorBox, PageHeader, Skeleton } from "@/components/ui";

export default function Notifications() {
  useTitle("Notifications");
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useFetch<any>(`/notifications?page=${page}&pageSize=15`);
  if (error) return <ErrorBox message={error} retry={reload} />;
  return (
    <>
      <PageHeader title="Notifications" subtitle="Registration, payment, certificate and scholarship updates" actions={<button className="btn-secondary" onClick={() => api.post("/notifications/read-all").then(reload)}>Mark all as read</button>} />
      <div className="card divide-y">
        {loading && !data ? <div className="space-y-3 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div> : data.items.length === 0 ? <Empty text="You have no notifications yet." /> :
          data.items.map((n: any) => (
            <button key={n.id} onClick={() => !n.readAt && api.post(`/notifications/${n.id}/read`).then(reload)} className={`block w-full px-5 py-4 text-left ${n.readAt ? "" : "bg-brand-soft/60"}`}>
              <div className="flex items-center justify-between gap-2"><p className="font-semibold">{n.title}</p>{!n.readAt && <span className="h-2 w-2 rounded-full bg-brand" aria-label="Unread" />}</div>
              <p className="text-sm text-slate-600">{n.message}</p><p className="mt-1 text-xs text-slate-400">{dateTime(n.createdAt)}</p>
            </button>))}
      </div>
      {data?.totalPages > 1 && <div className="mt-4 flex justify-center gap-2"><button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><button className="btn-secondary" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</button></div>}
    </>
  );
}
