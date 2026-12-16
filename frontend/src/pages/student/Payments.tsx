import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import { useFetch, useTitle } from "@/lib/hooks";
import { download } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { dateTime, inr } from "@/lib/format";
import { Badge, Empty, ErrorBox, PageHeader, Skeleton } from "@/components/ui";

export default function Payments() {
  useTitle("Payments");
  const t = useToast();
  const { data, loading, error, reload } = useFetch<any[]>("/student/payments");
  if (error) return <ErrorBox message={error} retry={reload} />;
  return (
    <>
      <PageHeader title="Payments & receipts" subtitle="A payment counts only after our server verifies it with the payment gateway." />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[560px]"><thead className="bg-slate-50"><tr>{["Receipt no.", "Date", "Amount", "Status", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {loading ? <tr><td colSpan={5} className="p-4"><Skeleton /></td></tr> : data?.map((p) => (
              <tr key={p.id}><td className="td font-mono text-xs">{p.receiptNo}</td><td className="td">{dateTime(p.paidAt ?? p.createdAt)}</td><td className="td font-semibold">{inr(p.amount)}</td>
                <td className="td"><Badge status={p.status} />{p.failureReason && <p className="mt-1 text-xs text-slate-400">{p.failureReason}</p>}</td>
                <td className="td text-right">{["SUCCESS", "REFUNDED"].includes(p.status) && <button className="btn-secondary px-3 py-1.5" onClick={() => download(`/student/payments/${p.id}/receipt`, "receipt.pdf").catch(t.err)}><Download size={14} />Receipt</button>}</td></tr>))}
          </tbody></table>
        {data?.length === 0 && <Empty text="No payments yet.">{<Link to="/student/registration" className="btn-primary">Go to registration</Link>}</Empty>}
      </div>
    </>
  );
}
