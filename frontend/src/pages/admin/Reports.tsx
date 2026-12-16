import { useState } from "react";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { download, qs } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { Field, PageHeader } from "@/components/ui";

const REPORTS: [string, string, string][] = [
  ["students", "Student register", "All students with registration, college and payment status"],
  ["payments", "Payment & revenue report", "Every payment with status, amount, transaction and college"],
  ["awards", "Scholarship awards", "Awards with amounts and verification status"],
  ["colleges", "College-wise report", "Students, revenue and awards per college"],
  ["scholarships", "Scholarship-wise report", "Applications and outcomes per scholarship"],
  ["success", "Student success report", "Verified awards only"],
  ["periodic", "Daily / monthly / annual", "Registrations and revenue grouped by period"],
];

export default function Reports() {
  useTitle("Reports");
  const t = useToast();
  const { data: ref } = useFetch<any>("/public/reference");
  const [f, setF] = useState<Record<string, string>>({});
  const [type, setType] = useState("students");
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const params = { ...f, ...(type === "periodic" ? { period: f.period ?? "monthly" } : {}) };
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });

  async function show() {
    setBusy(true);
    try { const { api } = await import("@/lib/api"); setPreview(await api.get(`/admin/reports/${type}` + qs({ ...params, format: "json" }))); } catch (e) { t.err(e); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHeader title="Reports & exports" subtitle="Filter, preview and download as Excel, CSV or PDF." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-2">{REPORTS.map(([k, l, d]) => <button key={k} onClick={() => { setType(k); setPreview(null); }} className={`card block w-full p-4 text-left ${type === k ? "ring-2 ring-brand" : ""}`}><p className="font-semibold">{l}</p><p className="text-xs text-slate-500">{d}</p></button>)}</div>
        <div className="lg:col-span-2">
          <div className="card p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From"><input type="date" className="input" onChange={set("from")} /></Field><Field label="To"><input type="date" className="input" onChange={set("to")} /></Field>
              <Field label="College"><select className="input" onChange={set("collegeId")}><option value="">All colleges</option>{ref?.colleges.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="Academic year"><select className="input" onChange={set("academicYearId")}><option value="">All years</option>{ref?.academicYears.map((c: any) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
              {type === "periodic" && <Field label="Group by"><select className="input" onChange={set("period")} defaultValue="monthly"><option value="daily">Daily</option><option value="monthly">Monthly</option><option value="annual">Annual</option></select></Field>}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-primary" onClick={show} disabled={busy}>Preview</button>
              {(["xlsx", "csv", "pdf"] as const).map((fmt) => <button key={fmt} className="btn-secondary" onClick={() => download(`/admin/reports/${type}` + qs({ ...params, format: fmt }), `${type}.${fmt}`).catch(t.err)}>{fmt === "pdf" ? <FileText size={15} /> : fmt === "xlsx" ? <FileSpreadsheet size={15} /> : <Download size={15} />}{fmt.toUpperCase()}</button>)}
            </div>
          </div>
          {preview && (
            <div className="card mt-4 overflow-x-auto"><h3 className="px-4 pt-4 font-bold">{preview.title}</h3>
              <table className="mt-2 w-full min-w-[500px]"><thead className="bg-slate-50"><tr>{preview.columns.map((c: string) => <th key={c} className="th">{c}</th>)}</tr></thead><tbody className="divide-y">{preview.rows.slice(0, 50).map((r: any[], i: number) => <tr key={i}>{r.map((c, j) => <td key={j} className="td">{c ?? "—"}</td>)}</tr>)}</tbody></table>
              <p className="px-4 py-2 text-xs text-slate-400">{preview.rows.length} rows{preview.rows.length > 50 ? " (first 50 shown — download for all)" : ""}</p>
            </div>)}
        </div>
      </div>
    </>
  );
}
