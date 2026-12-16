import { useState } from "react";
import { api } from "@/lib/api";
import { useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { dateTime } from "@/lib/format";
import { Badge, Column, DataTable, Modal, PageHeader } from "@/components/ui";
import { TicketThread } from "../student/Support";

export default function Tickets() {
  useTitle("Support tickets");
  const t = useToast();
  const [sel, setSel] = useState<any>(null);
  const [key, setKey] = useState(0);
  const cols: Column<any>[] = [
    { key: "s", header: "Subject", render: (x) => <span className="font-semibold">{x.subject}</span> },
    { key: "st", header: "Student", render: (x) => x.student?.profile?.fullName ?? x.student?.user?.loginId },
    { key: "m", header: "Messages", render: (x) => x._count?.messages },
    { key: "u", header: "Updated", render: (x) => dateTime(x.updatedAt) },
    { key: "stat", header: "Status", render: (x) => <Badge status={x.status} /> },
  ];
  return (
    <>
      <PageHeader title="Support tickets" subtitle="Questions raised by students." />
      <DataTable<any> endpoint="/admin/tickets" columns={cols} refreshKey={key} search={false} onRow={setSel} filters={[{ key: "status", label: "Status", options: [["OPEN", "Open"], ["IN_PROGRESS", "In progress"], ["RESOLVED", "Resolved"], ["CLOSED", "Closed"]] }]} />
      <Modal open={!!sel} onClose={() => { setSel(null); setKey((k) => k + 1); }} title={sel?.subject ?? ""} wide>
        {sel && <>
          <div className="mb-3 flex items-center gap-2 text-sm"><span className="text-slate-500">Set status:</span>{["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"].map((s) => <button key={s} className={`badge ${sel.status === s ? "bg-brand text-white" : "bg-slate-100"}`} onClick={() => api.patch(`/admin/tickets/${sel.id}`, { status: s }).then(() => setSel({ ...sel, status: s })).catch(t.err)}>{s.replace("_", " ")}</button>)}</div>
          <TicketThread id={sel.id} base="/admin/tickets" />
        </>}
      </Modal>
    </>
  );
}
