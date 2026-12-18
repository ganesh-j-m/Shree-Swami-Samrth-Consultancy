import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, FileSpreadsheet, FileText, RefreshCw, ShieldCheck, X } from "lucide-react";
import { api, download } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { useAuth } from "@/lib/auth";
import { FySelect } from "@/components/FySelect";
import { Bars, ChartCard } from "@/components/Charts";
import { dateTime, date, inr, num } from "@/lib/format";
import { Badge, DataTable, Field, Modal, PageHeader, Skeleton, StatCard } from "@/components/ui";

/** Re-fetches every `ms` while the tab is visible (controlled automatic refresh). */
function usePoll(reload: () => void, ms = 20000) {
  useEffect(() => { const id = setInterval(() => { if (!document.hidden) reload(); }, ms); return () => clearInterval(id); }, [reload, ms]);
}

export function FinanceOverview() {
  useTitle("Colleges & finance");
  const nav = useNavigate();
  const t = useToast();
  const [fy, setFy] = useState<number | undefined>();
  const { data: d, reload, loading } = useFetch<any>(`/admin/finance/summary${fy ? `?fy=${fy}` : ""}`);
  usePoll(reload);
  const tot = d?.totals ?? {};
  return (
    <>
      <PageHeader title="Colleges & finance" subtitle="All colleges in one place. Figures are calculated on the server from verified records and refresh automatically." actions={<div className="flex flex-wrap items-center gap-2">{d && <FySelect years={d.years} value={fy ?? d.fy} onChange={setFy} />}<button className="btn-secondary" onClick={reload}><RefreshCw size={16} />Refresh</button></div>} />
      <div className="mb-5 grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard loading={loading} label="Colleges" value={num(d?.totalColleges)} /><StatCard loading={loading} label="Registered students" value={num(tot.registeredStudents)} />
        <StatCard loading={loading} label="Registration fees" value={inr(tot.registrationFees)} /><StatCard loading={loading} label="Scholarship recipients" value={num(tot.recipients)} />
        <StatCard loading={loading} label="Scholarship received (verified)" value={inr(tot.amountReceived)} /><StatCard loading={loading} label="Distributed" value={inr(tot.amountDistributed)} /><StatCard loading={loading} label="Pending payments" value={`${num(tot.pendingReceiptCount)} · ${inr(tot.pendingReceiptAmount)}`} hint="Entered by colleges, awaiting verification" /><StatCard loading={loading} label="Financial transactions" value={num(d?.totalTransactions)} />
        <StatCard loading={loading} label="Rejected applications" value={num(tot.rejectedApplications)} /><StatCard loading={loading} label="Waiting applications" value={num(tot.waitingApplications)} /><StatCard loading={loading} label="Outstanding" value={inr(tot.outstanding)} /><StatCard loading={loading} label="Annual scholarship amount" value={inr(tot.amountReceived)} />
      </div>
      <div className="card mb-5 overflow-x-auto"><table className="w-full min-w-[900px]"><thead className="bg-slate-50"><tr>{["College", "Registered", "Reg. fees", "Recipients", "Received", "Distributed", "Pending receipts", "Rejected", "Waiting"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
        <tbody className="divide-y">{loading ? <tr><td colSpan={9} className="p-4"><Skeleton /></td></tr> : d?.colleges.map((c: any) => (
          <tr key={c.collegeId} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/admin/finance/colleges/${c.collegeId}?fy=${d.fy}`)}><td className="td font-semibold text-brand">{c.collegeName}</td><td className="td">{c.registeredStudents}</td><td className="td">{inr(c.registrationFees)}</td><td className="td">{c.recipients}</td><td className="td">{inr(c.amountReceived)}</td><td className="td">{inr(c.amountDistributed)}</td><td className="td">{c.pendingReceiptCount > 0 ? <span className="font-semibold text-amber-700">{c.pendingReceiptCount} · {inr(c.pendingReceiptAmount)}</span> : "0"}</td><td className="td">{c.rejectedApplications}</td><td className="td">{c.waitingApplications}</td></tr>))}
          {d && <tr className="bg-slate-50 font-bold"><td className="td">Total</td><td className="td">{tot.registeredStudents}</td><td className="td">{inr(tot.registrationFees)}</td><td className="td">{tot.recipients}</td><td className="td">{inr(tot.amountReceived)}</td><td className="td">{inr(tot.amountDistributed)}</td><td className="td">{tot.pendingReceiptCount}</td><td className="td">{tot.rejectedApplications}</td><td className="td">{tot.waitingApplications}</td></tr>}</tbody></table></div>
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Registrations by college" empty={!d?.colleges?.length}><Bars data={(d?.colleges ?? []).map((c: any) => ({ ...c, short: c.collegeName.slice(0, 14) }))} x="short" bars={[{ key: "registeredStudents", name: "Registered" }]} /></ChartCard>
        <div className="card p-4"><h3 className="mb-2 flex items-center gap-2 font-bold"><ShieldCheck size={18} className="text-brand" />Latest financial changes</h3>
          {d?.recentChanges?.length ? <ul className="space-y-1.5 text-sm">{d.recentChanges.map((r: any) => <li key={r.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-50 pb-1"><span><b>{r.action}</b> {r.details?.amount != null && `· ${inr(r.details.amount)}`} {r.details?.txnRef && `· ${r.details.txnRef}`}</span><span className="text-xs text-slate-400">{r.by ?? "system"} · {dateTime(r.createdAt)}</span></li>)}</ul> : <p className="text-sm text-slate-400">No changes yet.</p>}
          <p className="mt-2 text-xs text-slate-400">Updated {d && dateTime(d.serverTime)} · auto-refresh every 20 s</p></div>
      </div>
      <div className="mt-5 flex flex-wrap gap-2"><button className="btn-secondary" onClick={() => download(`/admin/finance/reports/audit?scope=consolidated&fy=${d?.fy ?? ""}&format=pdf`, "audit.pdf").catch(t.err)}><FileText size={16} />Consolidated audit PDF</button><button className="btn-secondary" onClick={() => download(`/admin/finance/reports/audit?scope=consolidated&fy=${d?.fy ?? ""}&format=xlsx`, "audit.xlsx").catch(t.err)}><FileSpreadsheet size={16} />Excel</button></div>
    </>
  );
}

export function FinanceCollege() {
  const { id } = useParams();
  const nav = useNavigate();
  const t = useToast();
  const [fy, setFy] = useState<number | undefined>(Number(new URLSearchParams(location.search).get("fy")) || undefined);
  const { data: d, reload } = useFetch<any>(`/admin/finance/colleges/${id}${fy ? `?fy=${fy}` : ""}`);
  usePoll(reload);
  useTitle(d?.stats.collegeName ?? "College");
  if (!d) return <Skeleton className="h-64" />;
  const s = d.stats, rc = d.reconciliation;
  return (
    <>
      <button className="btn-ghost mb-2" onClick={() => nav("/admin/finance")}><ArrowLeft size={16} />All colleges</button>
      <PageHeader title={s.collegeName} subtitle={`${s.university ?? ""} · year ${s.fyLabel}`} actions={<div className="flex flex-wrap items-center gap-2"><FySelect years={d.years} value={fy ?? s.fy} onChange={setFy} /><button className="btn-secondary" onClick={() => download(`/admin/finance/reports/audit?scope=college&collegeId=${id}&fy=${s.fy}&format=pdf`, "college-audit.pdf").catch(t.err)}><FileText size={16} />Audit PDF</button><button className="btn-secondary" onClick={() => download(`/admin/finance/reports/audit?scope=college&collegeId=${id}&fy=${s.fy}&format=xlsx`, "college-audit.xlsx").catch(t.err)}><FileSpreadsheet size={16} />Excel</button></div>} />
      <div className="mb-5 grid grid-cols-2 gap-4 md:grid-cols-4">{([["Registered", num(s.registeredStudents)], ["Registration fees", inr(s.registrationFees)], ["Recipients", num(s.recipients)], ["Not receiving", num(s.nonRecipients)], ["Received (verified)", inr(s.amountReceived)], ["Distributed", inr(s.amountDistributed)], ["Outstanding", inr(s.outstanding)], ["Pending receipts", `${s.pendingReceiptCount} · ${inr(s.pendingReceiptAmount)}`], ["Pending applications", num(s.pendingApplications)], ["Waiting", num(s.waitingApplications)], ["Rejected", num(s.rejectedApplications)], ["Growth", s.growthPercent == null ? "n/a" : `${s.growthPercent}%`]] as [string, any][]).map(([l, v]) => <StatCard key={l} label={l} value={v} />)}</div>
      <div className={`mb-5 rounded-xl p-3 text-sm ${rc.clean ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>Reconciliation: registration fees difference <b>{inr(rc.registrationFees.difference)}</b> · scholarship receipts difference <b>{inr(rc.scholarshipReceipts.difference)}</b> · manual adjustments {inr(rc.manualAdjustments.registrationFees + rc.manualAdjustments.scholarshipReceipts)} {rc.clean ? "✔ reconciled" : "✖ investigate"}</div>
      <ChartCard title="Registrations and scholarship received per month" empty={!d.monthly.some((m: any) => m.registrations || m.received)}><Bars data={d.monthly} x="month" bars={[{ key: "registrations", name: "Registrations" }]} /></ChartCard>
    </>
  );
}

function ReceiptsTab() {
  const t = useToast();
  const { can } = useAuth();
  const [k, setK] = useState(0);
  const [rej, setRej] = useState<any>(null), [reason, setReason] = useState("");
  const verify = async (id: string) => { try { await api.post(`/admin/finance/receipts/${id}/verify`, {}); t.ok("Verified and added to the ledger"); setK(k + 1); } catch (e) { t.err(e); } };
  const reject = async () => { try { await api.post(`/admin/finance/receipts/${rej.id}/reject`, { reason }); setRej(null); setReason(""); setK(k + 1); } catch (e) { t.err(e); } };
  return (<>
    <DataTable<any> endpoint="/admin/finance/receipts" refreshKey={k} searchPlaceholder="Search student, mobile, transaction ref…" filters={[{ key: "status", label: "Status", options: [["PENDING", "Pending"], ["VERIFIED", "Verified"], ["REJECTED", "Rejected"], ["ALL", "All"]] }]}
      columns={[{ key: "collegeName", header: "College" }, { key: "studentName", header: "Student", render: (r) => <div><b>{r.studentName}</b><p className="text-xs text-slate-400">{r.studentMobile}{!r.matched && <span className="text-amber-700"> · no registration record</span>}</p></div> }, { key: "category", header: "Category", render: (r) => r.category || "—" }, { key: "amount", header: "Amount", render: (r) => <b>{inr(r.amount)}</b> }, { key: "paymentDate", header: "Paid on", render: (r) => date(r.paymentDate) }, { key: "txnRef", header: "Txn ref", render: (r) => <span className="font-mono text-xs">{r.txnRef}</span> }, { key: "enteredBy", header: "Entered by" },
        { key: "status", header: "Status", render: (r) => <div><Badge status={r.status} />{r.verifiedBy && <p className="text-[11px] text-slate-400">{r.verifiedBy}</p>}</div> },
        { key: "act", header: "", render: (r) => r.status === "PENDING" && can("payments.verify") ? <div className="flex gap-1" onClick={(e) => e.stopPropagation()}><button className="btn-primary px-2 py-1" onClick={() => verify(r.id)}><Check size={14} />Verify</button><button className="btn-secondary px-2 py-1 text-red-600" onClick={() => setRej(r)}><X size={14} /></button></div> : null }]} />
    <Modal open={!!rej} onClose={() => setRej(null)} title="Reject receipt"><Field label="Reason (shown to the college) *"><textarea className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field><div className="mt-3 flex justify-end gap-2"><button className="btn-secondary" onClick={() => setRej(null)}>Cancel</button><button className="btn-danger" disabled={reason.trim().length < 5} onClick={reject}>Reject</button></div></Modal></>);
}

function LedgerTab() {
  const t = useToast();
  const { user } = useAuth();
  const [k, setK] = useState(0);
  const [adj, setAdj] = useState<any>(null), [amt, setAmt] = useState(""), [reason, setReason] = useState("");
  const save = async () => { try { await api.post(`/admin/finance/ledger/${adj.id}/adjust`, { newAmount: Number(amt), reason }); t.ok("Adjustment entry added (the original stays unchanged)"); setAdj(null); setK(k + 1); } catch (e) { t.err(e); } };
  return (<>
    <p className="mb-3 text-sm text-slate-500">The ledger is append-only: nothing can be edited or deleted. A correction is a separate adjustment row showing previous, new and difference.</p>
    <DataTable<any> endpoint="/admin/finance/ledger" refreshKey={k} searchPlaceholder="Search transaction ref or ID…" filters={[{ key: "type", label: "Type", options: [["REGISTRATION_FEE", "Registration fee"], ["SCHOLARSHIP_RECEIPT", "Scholarship receipt"], ["ADJUSTMENT", "Adjustment"]] }]}
      columns={[{ key: "createdAt", header: "Date & time", render: (r) => dateTime(r.createdAt) }, { key: "id", header: "Entry ID", render: (r) => <span className="font-mono text-xs">{r.id.slice(0, 8)}</span> }, { key: "type", header: "Type", render: (r) => <Badge status={r.type === "ADJUSTMENT" ? "PENDING" : "VERIFIED"} label={r.type.replace(/_/g, " ").toLowerCase()} /> }, { key: "collegeName", header: "College" }, { key: "txnRef", header: "Txn ref", render: (r) => <span className="font-mono text-xs">{r.txnRef ?? "—"}</span> },
        { key: "previousAmount", header: "Previous", render: (r) => inr(r.previousAmount) }, { key: "newAmount", header: "New", render: (r) => inr(r.newAmount) }, { key: "difference", header: "Difference", render: (r) => <b className={Number(r.difference) < 0 ? "text-red-600" : "text-emerald-700"}>{inr(r.difference)}</b> },
        { key: "createdBy", header: "Updated by" }, { key: "verifiedBy", header: "Verified by", render: (r) => r.verifiedBy || "—" }, { key: "reason", header: "Reason", render: (r) => <span className="text-xs">{r.reason ?? ""}</span> },
        { key: "act", header: "", render: (r) => user?.role === "SUPER_ADMIN" && r.type !== "ADJUSTMENT" ? <button className="btn-secondary px-2 py-1 text-xs" onClick={(e) => { e.stopPropagation(); setAdj(r); setAmt(String(Number(r.amount))); }}>Adjust</button> : null }]} />
    <Modal open={!!adj} onClose={() => setAdj(null)} title="Add adjustment entry">
      <p className="mb-2 text-sm text-slate-500">Original: {adj && inr(adj.amount)} ({adj?.txnRef}). A new adjustment row will be recorded; the original is never changed.</p>
      <Field label="Correct amount (₹)"><input className="input" type="number" min="0" step="0.01" value={amt} onChange={(e) => setAmt(e.target.value)} /></Field>
      <Field label="Reason * (min 10 characters)"><textarea className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="mt-3 flex justify-end gap-2"><button className="btn-secondary" onClick={() => setAdj(null)}>Cancel</button><button className="btn-primary" disabled={reason.trim().length < 10 || amt === ""} onClick={save}>Record adjustment</button></div></Modal></>);
}

export default function FinanceAudit() {
  useTitle("Receipts & audit");
  const { can } = useAuth();
  const [tab, setTab] = useState(can("payments.verify") ? "receipts" : "ledger");
  const tabs = [["receipts", "Scholarship receipts", can("payments.verify")], ["ledger", "Financial audit ledger", can("finance.audit")]] as const;
  return (<><PageHeader title="Receipts & financial audit" subtitle="Verify college-entered scholarship payments and inspect every transaction and adjustment." />
    <div className="mb-4 flex gap-2">{tabs.filter((x) => x[2]).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === k ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{l}</button>)}</div>
    {tab === "receipts" ? <ReceiptsTab /> : <LedgerTab />}</>);
}
