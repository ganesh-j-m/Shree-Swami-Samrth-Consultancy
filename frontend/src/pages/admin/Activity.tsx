import { useTitle } from "@/lib/hooks";
import { dateTime } from "@/lib/format";
import { Column, DataTable, PageHeader } from "@/components/ui";

export default function Activity() {
  useTitle("Activity log");
  const cols: Column<any>[] = [
    { key: "t", header: "When", render: (a) => dateTime(a.createdAt) },
    { key: "u", header: "User", render: (a) => <span>{a.user?.fullName ?? "—"} <span className="text-xs text-slate-400">{a.user?.loginId}</span></span> },
    { key: "a", header: "Action", render: (a) => <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{a.action}</code> },
    { key: "e", header: "Entity", render: (a) => a.entity },
    { key: "d", header: "Details", render: (a) => <span className="line-clamp-2 max-w-xs text-xs text-slate-500">{a.details ? JSON.stringify(a.details) : ""}</span> },
    { key: "ip", header: "IP", render: (a) => <span className="text-xs text-slate-400">{a.ipAddress}</span> },
  ];
  return (<><PageHeader title="Activity log" subtitle="Immutable record of staff and system actions." /><DataTable<any> endpoint="/admin/activity" columns={cols} search={false} /></>);
}
