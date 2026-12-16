import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Eye, KeyRound, Power, Trash2, X } from "lucide-react";
import { api, download, openFile } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date, dateTime, inr, title } from "@/lib/format";
import { Badge, Confirm, ErrorBox, Field, Modal, Skeleton } from "@/components/ui";
import { TempPasswordNotice } from "./Students";

export default function StudentDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const t = useToast();
  const { can, user } = useAuth();
  const { data: s, loading, error, reload } = useFetch<any>(`/admin/students/${id}`);
  useTitle(s?.profile?.fullName ?? "Student");
  const [tab, setTab] = useState("profile");
  const [edit, setEdit] = useState(false);
  const [ef, setEf] = useState<any>({});
  const [creds, setCreds] = useState<any>(null);
  const [confirm, setConfirm] = useState<null | "toggle" | "delete" | "reset">(null);
  const [rejectDoc, setRejectDoc] = useState<any>(null);
  const [remarks, setRemarks] = useState("");
  const isSuper = user?.role === "SUPER_ADMIN";
  if (error) return <ErrorBox message={error} retry={reload} />;
  if (loading || !s) return <Skeleton className="h-64" />;
  const p = s.profile ?? {};
  const active = s.user?.isActive;

  const verify = (docId: string, status: string, rem?: string) => api.patch(`/admin/students/documents/${docId}/verify`, { status, remarks: rem }).then(() => { t.ok("Updated"); setRejectDoc(null); setRemarks(""); reload(); }).catch(t.err);
  const row = (k: string, v: any) => <div className="flex justify-between border-b border-slate-100 py-2 text-sm"><dt className="text-slate-500">{k}</dt><dd className="max-w-[60%] text-right font-medium">{v ?? "—"}</dd></div>;
  const tabs = ["profile", "documents", "payments", "scholarships"];

  return (
    <>
      <Link to="/admin/students" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500"><ArrowLeft size={14} />All students</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-bold">{p.fullName ?? s.user?.loginId}</h1><p className="text-sm text-slate-500">{s.user?.loginId} · {s.registrationId ?? "Not registered yet"} · {s.academicYear?.label}</p><div className="mt-2 flex gap-2"><Badge status={s.status} />{!active && <Badge status="INACTIVE" />}{s.isDemo && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">DEMO</span>}</div></div>
        <div className="flex flex-wrap gap-2">
          {can("students.edit") && <button className="btn-secondary" onClick={() => { setEf({ fullName: p.fullName ?? "", mobile: p.mobile ?? "", email: p.email ?? "", address: p.address ?? "", district: p.district ?? "", percentage: p.percentage ?? "", prn: p.prn ?? "" }); setEdit(true); }}>Edit</button>}
          {isSuper && <button className="btn-secondary" onClick={() => setConfirm("toggle")}><Power size={14} />{active ? "Deactivate" : "Activate"}</button>}
          {isSuper && <button className="btn-secondary" onClick={() => setConfirm("reset")}><KeyRound size={14} />Reset password</button>}
          {isSuper && <button className="btn-danger" onClick={() => setConfirm("delete")}><Trash2 size={14} />Delete</button>}
        </div>
      </div>
      {s.missingFields?.length > 0 && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Incomplete profile: {s.missingFields.join(", ")}</p>}
      <div className="mb-4 flex gap-1 border-b" role="tablist">{tabs.map((x) => <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)} className={`border-b-2 px-4 py-2 text-sm font-semibold capitalize ${tab === x ? "border-brand text-brand" : "border-transparent text-slate-500"}`}>{x}</button>)}</div>

      {tab === "profile" && (
        <div className="grid gap-6 md:grid-cols-2">
          <dl className="card p-5"><h3 className="mb-2 font-bold">Personal</h3>{row("Date of birth", date(p.dob))}{row("Gender", title(p.gender))}{row("Mobile", p.mobile)}{row("Email", p.email)}{row("Address", p.address)}{row("District / State", `${p.district ?? "—"} / ${p.state ?? "—"}`)}{row("PIN", p.pinCode)}{row("Last login", dateTime(s.user?.lastLoginAt))}</dl>
          <dl className="card p-5"><h3 className="mb-2 font-bold">Academic & financial</h3>{row("College", p.college?.name)}{row("University", p.universityName)}{row("Course", p.course?.name)}{row("Stream", p.stream)}{row("Year / semester", `${p.currentYear ?? "—"} / ${p.semester ?? "—"}`)}{row("PRN", p.prn)}{row("Percentage", p.percentage && `${p.percentage}%`)}{row("Family income", p.familyIncome && inr(p.familyIncome))}{row("Bank account", p.bankAccountMasked)}{row("IFSC", p.ifsc)}</dl>
        </div>)}

      {tab === "documents" && (
        <div className="card divide-y">
          {s.documents.length === 0 && <p className="p-6 text-center text-sm text-slate-400">No documents uploaded.</p>}
          {s.documents.map((d: any) => (
            <div key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <div className="min-w-[180px] flex-1"><p className="font-semibold">{title(d.type)}</p><p className="text-xs text-slate-400">{d.originalName} · {dateTime(d.createdAt)}</p>{d.remarks && <p className="text-xs text-red-600">{d.remarks}</p>}</div>
              <Badge status={d.verificationStatus} />
              <button className="btn-secondary px-3 py-1.5" onClick={() => openFile(`/documents/${d.id}/file`).catch(t.err)}><Eye size={14} />View</button>
              {can("documents.verify") && <><button className="btn-secondary px-3 py-1.5 text-emerald-700" onClick={() => verify(d.id, "VERIFIED")}><Check size={14} />Verify</button><button className="btn-secondary px-3 py-1.5 text-red-700" onClick={() => setRejectDoc(d)}><X size={14} />Reject</button></>}
            </div>))}
        </div>)}

      {tab === "payments" && (
        <div className="card overflow-x-auto"><table className="w-full min-w-[560px]"><thead className="bg-slate-50"><tr>{["Receipt", "Date", "Amount", "Status", "Notes"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody className="divide-y">
          {s.payments.map((x: any) => <tr key={x.id}><td className="td font-mono text-xs">{x.receiptNo}</td><td className="td">{dateTime(x.paidAt ?? x.createdAt)}</td><td className="td">{inr(x.amount)}</td><td className="td"><Badge status={x.status} /></td><td className="td text-xs text-slate-500">{x.failureReason ?? x.refundReason ?? ""}</td></tr>)}</tbody></table>
          {s.payments.length === 0 && <p className="p-6 text-center text-sm text-slate-400">No payments.</p>}
          {s.certificates?.map((c: any) => <div key={c.id} className="flex items-center justify-between border-t px-5 py-3 text-sm"><span>Certificate <b>{c.certificateNo}</b> {c.revokedAt && <Badge status="REVOKED" />}</span>{can("certificates.manage") && <button className="btn-secondary px-3 py-1.5" onClick={() => download(`/admin/certificates/${c.id}/pdf`, "certificate.pdf").catch(t.err)}>Download PDF</button>}</div>)}
        </div>)}

      {tab === "scholarships" && (
        <div className="space-y-3">
          {s.applications.length === 0 && <p className="card p-6 text-center text-sm text-slate-400">No scholarship applications.</p>}
          {s.applications.map((a: any) => (
            <div key={a.id} className="card p-4">
              <div className="flex items-center justify-between"><p className="font-semibold">{a.scholarship.name}<span className="ml-2 text-xs font-normal text-slate-400">{a.scholarship.provider}</span></p><Badge status={a.status} /></div>
              {a.award && <p className="mt-1 text-sm">Award {inr(a.award.amount)} on {date(a.award.awardDate)} · <Badge status={a.award.verificationStatus} /></p>}
              <ul className="mt-2 space-y-1 text-xs text-slate-500">{a.history.map((h: any) => <li key={h.id}>{dateTime(h.createdAt)} — {title(h.toStatus)}{h.remarks ? ` (${h.remarks})` : ""}</li>)}</ul>
            </div>))}
        </div>)}

      <Modal open={edit} onClose={() => setEdit(false)} title="Edit student">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const b: any = { ...ef }; Object.keys(b).forEach((k) => b[k] === "" && delete b[k]); try { await api.patch(`/admin/students/${id}`, b); t.ok("Saved"); setEdit(false); reload(); } catch (er) { t.err(er); } }}>
          {Object.entries({ fullName: "Full name", mobile: "Mobile", email: "Email", address: "Address", district: "District", prn: "PRN", percentage: "Percentage" }).map(([k, l]) => <Field key={k} label={l}><input className="input" value={ef[k] ?? ""} onChange={(e) => setEf({ ...ef, [k]: e.target.value })} /></Field>)}
          <button className="btn-primary w-full">Save changes</button>
        </form>
      </Modal>
      <Modal open={!!rejectDoc} onClose={() => setRejectDoc(null)} title="Reject document"><p className="mb-2 text-sm text-slate-500">The student is notified and asked to upload a better copy.</p><textarea className="input" rows={3} placeholder="Reason (e.g. photo is blurry)" value={remarks} onChange={(e) => setRemarks(e.target.value)} /><button className="btn-danger mt-3 w-full" onClick={() => verify(rejectDoc.id, "REJECTED", remarks)}>Reject document</button></Modal>
      <Confirm open={confirm === "toggle"} onClose={() => setConfirm(null)} title={active ? "Deactivate account?" : "Activate account?"} text={active ? "The student will be signed out and unable to log in." : "The student will be able to log in again."} onConfirm={() => api.post(`/admin/students/${id}/active`, { isActive: !active }).then(() => { setConfirm(null); reload(); }).catch(t.err)} />
      <Confirm danger open={confirm === "delete"} onClose={() => setConfirm(null)} title="Delete student?" text="The record is soft-deleted (hidden, kept for audit). The student can no longer log in." onConfirm={() => api.del(`/admin/students/${id}`).then(() => nav("/admin/students")).catch(t.err)} />
      <Confirm open={confirm === "reset"} onClose={() => setConfirm(null)} title="Reset password?" text="A new temporary password is generated and shown once. The student must change it at next login." onConfirm={() => api.post(`/admin/students/${id}/reset-password`).then((r) => { setConfirm(null); setCreds(r); }).catch(t.err)} />
      {creds && <TempPasswordNotice loginId={s.user?.loginId} tempPassword={creds.tempPassword} onClose={() => setCreds(null)} />}
    </>
  );
}
