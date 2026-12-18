import { useState } from "react";
import { ArrowLeft, Building2, Check, Download, Eye, FileArchive, FileText, RotateCcw, X } from "lucide-react";
import { api, download } from "@/lib/api";
import { PreviewModal } from "@/lib/blob";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { useAuth } from "@/lib/auth";
import { date, dateTime } from "@/lib/format";
import { Badge, DataTable, Field, Modal, PageHeader, Skeleton } from "@/components/ui";
import { SECTIONS } from "@/pages/student/application/formConfig";

const DOC_TONE: Record<string, string> = { PENDING: "PENDING", VERIFIED: "VERIFIED", REJECTED: "REJECTED" };

function StudentRecord({ id, onBack }: { id: string; onBack(): void }) {
  const t = useToast();
  const { can } = useAuth();
  const { data: r, reload } = useFetch<any>(`/admin/docs/students/${id}`);
  const [tab, setTab] = useState("personal");
  const [view, setView] = useState<any>(null);
  const [rev, setRev] = useState<{ doc: any; action: string } | null>(null);
  const [remarks, setRemarks] = useState("");
  const [st, setSt] = useState<{ status: string } | null>(null);
  if (!r) return <Skeleton className="h-64" />;
  const form = r.form ?? {};
  const review = async (docId: string, action: string, remarks?: string) => { try { await api.post(`/admin/docs/documents/${docId}/review`, { action, remarks }); setRev(null); setRemarks(""); t.ok("Saved"); reload(); } catch (e) { t.err(e); } };
  const setStatus = async () => { try { await api.post(`/admin/docs/students/${id}/application-status`, { status: st!.status, remarks: remarks || undefined }); t.ok("Status updated"); setSt(null); setRemarks(""); reload(); } catch (e) { t.err(e); } };
  const sec = (i: number) => SECTIONS[i];
  const dl = (f: any) => String(f.options?.find(([v]: any) => v === form[f.key])?.[1] ?? form[f.key] ?? "—") || "—";
  const TabBtn = ({ k, l }: { k: string; l: string }) => <button onClick={() => setTab(k)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tab === k ? "bg-brand text-white" : "bg-white ring-1 ring-slate-200 text-slate-600"}`}>{l}</button>;
  const Grid = ({ s }: { s: number }) => <dl className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">{sec(s).fields.filter((f) => !f.showIf || f.showIf(form)).map((f) => <div key={f.key} className="flex justify-between gap-3 border-b border-slate-100 py-1.5"><dt className="text-slate-500">{f.en}</dt><dd className="text-right font-medium">{dl(f)}</dd></div>)}</dl>;
  return (
    <>
      <button className="btn-ghost mb-2" onClick={onBack}><ArrowLeft size={16} />Back to student list</button>
      <PageHeader title={r.student.fullName ?? "Student"} subtitle={`${r.student.registrationId ?? "Not registered"} · ${r.student.college} · ${r.student.mobile}`}
        actions={<div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={() => download(`/admin/docs/students/${id}/info.pdf?download=1`, "student-information.pdf").catch(t.err)}><FileText size={16} />Info PDF</button><button className="btn-secondary" onClick={() => download(`/admin/docs/students/${id}/documents.zip`, "documents.zip").catch(t.err)}><FileArchive size={16} />All documents ZIP</button></div>} />
      <div className="card mb-4 flex flex-wrap items-center gap-3 p-4"><span className="text-sm text-slate-500">Application</span><Badge status="UNDER_REVIEW" label={r.application?.stage ?? "Registration Confirmed"} />{r.application?.applicationRef && <span className="font-mono text-sm">{r.application.applicationRef}</span>}{r.application?.remarks && <span className="text-sm text-slate-500">· {r.application.remarks}</span>}
        {r.application?.infoSubmittedAt && (can("applications.manage") || can("documents.verify") || can("documents.manage")) && <div className="ml-auto flex flex-wrap gap-2">{[["UNDER_REVIEW", "Under review"], ["CORRECTION_REQUIRED", "Correction required"], ["DOCUMENTS_VERIFIED", "Documents verified"], ["APPROVED", "Approve"], ["REJECTED", "Reject"]].map(([s, l]) => <button key={s} className={`px-3 py-1.5 ${s === "REJECTED" ? "btn-danger" : "btn-secondary"}`} onClick={() => setSt({ status: s })}>{l}</button>)}</div>}</div>
      <div className="mb-4 flex flex-wrap gap-2"><TabBtn k="personal" l="Personal information" /><TabBtn k="academic" l="Academic information" /><TabBtn k="bank" l="Bank information" /><TabBtn k="docs" l={`Uploaded documents (${r.documents.filter((d: any) => d.current).length})`} /><TabBtn k="history" l="Application history" /></div>
      <div className="card p-5">
        {tab === "personal" && (!r.application ? <p className="text-slate-500">The student has not started the information form.</p> : <><Grid s={0} /><h3 className="mb-2 mt-5 font-bold">Contact</h3><Grid s={1} /></>)}
        {tab === "academic" && (!r.application ? <p className="text-slate-500">No information submitted yet.</p> : <><Grid s={2} /><h3 className="mb-2 mt-5 font-bold">Current education</h3><Grid s={3} /></>)}
        {tab === "bank" && (!r.application ? <p className="text-slate-500">No information submitted yet.</p> : <><dl className="grid gap-x-8 sm:grid-cols-2 text-sm">{sec(4).fields.map((f) => <div key={f.key} className="flex justify-between border-b border-slate-100 py-1.5"><dt className="text-slate-500">{f.en}</dt><dd className="font-medium">{dl(f)}</dd></div>)}</dl><p className="mt-3 text-xs text-slate-400">Account number is stored encrypted. Every view of student data is audited.</p></>)}
        {tab === "docs" && <div className="space-y-3">{r.documents.map((d: any) => (
          <div key={d.key} className="rounded-xl border border-slate-100 p-3">
            <div className="flex flex-wrap items-center gap-2"><p className="min-w-[200px] flex-1 font-semibold">{d.label}{d.required && <span className="text-red-500"> *</span>}</p>
              {d.current ? <><Badge status={DOC_TONE[d.current.status]} label={d.current.status === "VERIFIED" ? "Approved" : d.current.status === "PENDING" ? "Needs verification" : d.current.reupload ? "Re-upload requested" : "Rejected"} />
                <button className="btn-secondary px-3 py-1.5" onClick={() => setView({ id: d.current.id, name: d.current.name })}><Eye size={14} />Preview</button>
                <button className="btn-secondary px-3 py-1.5" onClick={() => download(`/admin/docs/documents/${d.current.id}/file?download=1`, d.current.name).catch(t.err)}><Download size={14} />Download</button>
                {(can("documents.verify") || can("documents.manage")) && <><button className="btn-primary px-3 py-1.5" onClick={() => review(d.current.id, "VERIFY")}><Check size={14} />Approve</button><button className="btn-secondary px-3 py-1.5 text-red-600" onClick={() => setRev({ doc: d.current, action: "REJECT" })}><X size={14} />Reject</button><button className="btn-secondary px-3 py-1.5" onClick={() => setRev({ doc: d.current, action: "REUPLOAD" })}><RotateCcw size={14} />Request re-upload</button></>}</> : <span className="text-sm text-slate-400">{d.required ? "Not uploaded" : "Optional – not uploaded"}</span>}</div>
            {d.current && <p className="mt-1 text-xs text-slate-400">{d.current.name} · {d.current.sizeKb} KB · v{d.current.version} · {dateTime(d.current.uploadedAt)}{d.current.remarks && <span className="text-red-600"> · {d.current.remarks}</span>}</p>}
            {d.history.length > 0 && <details className="mt-1 text-xs"><summary className="cursor-pointer font-semibold text-brand">Old versions ({d.history.length})</summary><ul className="mt-1 space-y-1">{d.history.map((h: any) => <li key={h.id} className="flex items-center gap-2">v{h.version} · {h.name} · {dateTime(h.uploadedAt)} <button className="font-semibold text-brand" onClick={() => setView({ id: h.id, name: h.name })}>Preview</button></li>)}</ul></details>}
          </div>))}</div>}
        {tab === "history" && <div className="space-y-5">
          <div><h3 className="mb-2 font-bold">Submissions</h3>{r.application?.versions?.length ? <ul className="space-y-1 text-sm">{r.application.versions.map((v: any) => <li key={v.version}>Version {v.version} · {dateTime(v.createdAt)} {v.note && `· ${v.note}`}</li>)}</ul> : <p className="text-sm text-slate-500">Nothing submitted yet.</p>}</div>
          <div><h3 className="mb-2 font-bold">Registration payments</h3><ul className="space-y-1 text-sm">{r.payments.map((p: any) => <li key={p.id}><span className="font-mono">{p.referenceId}</span> · UTR {p.utr} · <Badge status={p.status === "SUCCESS" ? "VERIFIED" : p.status === "PENDING_VERIFICATION" ? "PENDING" : p.status} /> · {dateTime(p.submittedAt)}</li>)}</ul></div>
          <div><h3 className="mb-2 font-bold">Document access log</h3><ul className="max-h-60 space-y-1 overflow-auto text-xs text-slate-600">{r.accessLog.map((l: any) => <li key={l.id}>{dateTime(l.createdAt)} · {l.action}</li>)}</ul></div></div>}
      </div>
      <Modal open={!!rev || !!st} onClose={() => { setRev(null); setSt(null); setRemarks(""); }} title={rev ? (rev.action === "REJECT" ? "Reject document" : "Request re-upload") : "Update application status"}>
        <Field label={rev || ["CORRECTION_REQUIRED", "REJECTED"].includes(st?.status ?? "") ? "Remarks for the student *" : "Remarks (optional)"}><textarea className="input mr" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={500} /></Field>
        <div className="mt-3 flex justify-end gap-2"><button className="btn-secondary" onClick={() => { setRev(null); setSt(null); }}>Cancel</button>
          <button className="btn-primary" disabled={(!!rev || ["CORRECTION_REQUIRED", "REJECTED"].includes(st?.status ?? "")) && remarks.trim().length < 3} onClick={() => (rev ? review(rev.doc.id, rev.action, remarks) : setStatus())}>Confirm</button></div>
      </Modal>
      {view && <PreviewModal path={`/admin/docs/documents/${view.id}/file`} downloadPath={`/admin/docs/documents/${view.id}/file`} title={view.name} onClose={() => setView(null)} />}
    </>
  );
}

export default function StudentDocuments() {
  useTitle("All student documents");
  const [college, setCollege] = useState<any>(null);
  const [student, setStudent] = useState<string | null>(null);
  const { data: cols, loading } = useFetch<any[]>("/admin/docs/colleges");
  if (student) return <StudentRecord id={student} onBack={() => setStudent(null)} />;
  if (college) return (
    <>
      <button className="btn-ghost mb-2" onClick={() => setCollege(null)}><ArrowLeft size={16} />All colleges</button>
      <PageHeader title={college.name} subtitle="Choose a student to see the full record and documents." />
      <DataTable<any> endpoint={`/admin/docs/colleges/${college.id}/students`} onRow={(r) => setStudent(r.id)} searchPlaceholder="Search name, mobile, registration ID…"
        columns={[{ key: "fullName", header: "Student", render: (r) => <span className="font-semibold">{r.fullName}</span> }, { key: "registrationId", header: "Reg. ID", render: (r) => r.registrationId ?? "—" }, { key: "mobile", header: "Mobile" }, { key: "applicationRef", header: "Application", render: (r) => <span className="font-mono text-xs">{r.applicationRef ?? "—"}</span> }, { key: "stage", header: "Stage", render: (r) => <Badge status="UNDER_REVIEW" label={r.stage} /> }, { key: "docs", header: "Documents", render: (r) => <span className="text-xs">{r.docs.VERIFIED ?? 0} ✔ · {r.docs.PENDING ?? 0} pending · {r.docs.REJECTED ?? 0} ✖</span> }, { key: "submittedAt", header: "Submitted", render: (r) => date(r.submittedAt) }]} />
    </>
  );
  return (
    <>
      <PageHeader title="All student documents" subtitle="College → student → personal, academic, bank, documents and history." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{loading ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />) : cols?.map((c) => (
        <button key={c.id} onClick={() => setCollege(c)} className="card-hover p-4 text-left"><div className="flex items-center gap-2"><Building2 className="text-brand" /><p className="font-bold">{c.name}</p></div><p className="text-xs text-slate-400">{c.university}</p>
          <div className="mt-3 grid grid-cols-4 gap-1 text-center text-xs"><div><b className="block text-lg">{c.students}</b>students</div><div><b className="block text-lg">{c.registered}</b>registered</div><div><b className="block text-lg">{c.submitted}</b>submitted</div><div><b className="block text-lg text-amber-600">{c.pendingDocs}</b>to verify</div></div></button>))}</div>
    </>
  );
}
