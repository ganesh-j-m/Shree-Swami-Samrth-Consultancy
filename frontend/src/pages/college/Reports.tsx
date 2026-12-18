import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { download } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { FySelect } from "@/components/FySelect";
import { PageHeader } from "@/components/ui";

const KINDS: [string, string, string][] = [
  ["summary", "Annual summary & financial summary", "Registrations, fee collection, recipients, pending/rejected/waiting, received, distributed and outstanding amounts."],
  ["yearwise", "Year-wise statistics", "Last years side by side, with growth."],
  ["students", "All student records", "Every student with payment, application and scholarship details."],
  ["recipients", "Scholarship recipients", "Verified scholarship payments with student, amount, date and reference."],
  ["nonrecipients", "Students not receiving scholarships", "Registered students without a verified scholarship payment."],
  ["applications", "Pending, waiting and rejected applications", "Applications that still need a decision or were rejected."],
  ["incomplete", "Registered without a completed application", "Students who registered but did not finish the final submission."],
  ["unmatched", "Scholarship payments without a registration record", "Money entered for people who have no matching registration."],
];
export default function CollegeReports() {
  useTitle("Reports");
  const t = useToast();
  const [fy, setFy] = useState<number | undefined>();
  const { data: an } = useFetch<any>("/college/analytics");
  const y = fy ?? an?.fy;
  return (
    <>
      <PageHeader title="Reports" subtitle="Every report carries the consultancy name, logo, contact details and page numbers." actions={an && <FySelect years={an.years} value={y} onChange={setFy} />} />
      <div className="grid gap-4 md:grid-cols-2">{KINDS.map(([k, name, desc]) => (
        <div key={k} className="card p-4"><h3 className="font-bold">{name}</h3><p className="mt-1 text-sm text-slate-500">{desc}</p>
          <div className="mt-3 flex gap-2"><button className="btn-secondary px-3 py-1.5" onClick={() => download(`/college/reports?kind=${k}&fy=${y ?? ""}&format=pdf`, `${k}.pdf`).catch(t.err)}><FileText size={14} />PDF</button><button className="btn-secondary px-3 py-1.5" onClick={() => download(`/college/reports?kind=${k}&fy=${y ?? ""}&format=xlsx`, `${k}.xlsx`).catch(t.err)}><FileSpreadsheet size={14} />Excel</button></div></div>))}</div>
    </>
  );
}
