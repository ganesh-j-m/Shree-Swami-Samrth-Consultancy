import { useState } from "react";
import { Download, Ban } from "lucide-react";
import { api, download } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date } from "@/lib/format";
import { Badge, Column, Confirm, DataTable, PageHeader } from "@/components/ui";
import { useAuth } from "@/lib/auth";

export default function Certificates() {
  useTitle("Certificates");
  const t = useToast();
  const { user } = useAuth();
  const [key, setKey] = useState(0);
  const [rev, setRev] = useState<any>(null);
  const [reason, setReason] = useState("");
  const cols: Column<any>[] = [
    { key: "n", header: "Certificate no.", render: (c) => <span className="font-mono text-xs">{c.certificateNo}</span> },
    { key: "s", header: "Student", render: (c) => <div><p className="font-semibold">{c.student?.profile?.fullName}</p><p className="text-xs text-slate-400">{c.student?.registrationId}</p></div> },
    { key: "i", header: "Issued", render: (c) => date(c.issuedAt) },
    { key: "st", header: "Status", render: (c) => <Badge status={c.revokedAt ? "REVOKED" : "ISSUED"} /> },
    { key: "x", header: "", render: (c) => <div className="flex justify-end gap-1"><button className="btn-ghost p-2" aria-label="Download" onClick={() => download(`/admin/certificates/${c.id}/pdf`, "certificate.pdf").catch(t.err)}><Download size={15} /></button>{user?.role === "SUPER_ADMIN" && !c.revokedAt && <button className="btn-ghost p-2 text-red-600" aria-label="Revoke" onClick={() => setRev(c)}><Ban size={15} /></button>}</div> },
  ];
  return (
    <>
      <PageHeader title="Certificates" subtitle="Issued automatically after verified payment. Certificates confirm consultancy registration only." />
      <DataTable<any> endpoint="/admin/certificates" columns={cols} refreshKey={key} searchPlaceholder="Search certificate no., student, registration ID…" filters={[{ key: "revoked", label: "State", options: [["false", "Active"], ["true", "Revoked"]] }]} />
      <Confirm danger open={!!rev} onClose={() => setRev(null)} title="Revoke certificate?" text="Public verification will show it as invalid." onConfirm={() => reason.trim().length < 5 ? t.err(new Error("Enter a reason (min 5 characters)")) : api.post(`/admin/certificates/${rev.id}/revoke`, { reason }).then(() => { setRev(null); setReason(""); setKey((k) => k + 1); }).catch(t.err)}>
        <textarea className="input mt-3" rows={2} placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Confirm>
    </>
  );
}
