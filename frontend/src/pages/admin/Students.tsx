import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, Download, FileSpreadsheet, Plus, Upload, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { api, download, qs } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date } from "@/lib/format";
import { Badge, Column, DataTable, DemoTag, Field, Modal, PageHeader } from "@/components/ui";

export function TempPasswordNotice({ loginId, tempPassword, onClose }: { loginId: string; tempPassword: string; onClose(): void }) {
  const t = useToast();
  return (
    <Modal open onClose={onClose} title="Account created">
      <p className="text-sm text-slate-600">Share these credentials with the user securely. <b>The temporary password is shown only once</b> and they must change it at first login.</p>
      <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 font-mono text-sm"><p>Login ID: <b>{loginId}</b></p><p>Password: <b>{tempPassword}</b></p></div>
      <div className="mt-4 flex justify-end gap-2"><button className="btn-secondary" onClick={() => navigator.clipboard.writeText(`Login ID: ${loginId}\nPassword: ${tempPassword}`).then(() => t.ok("Copied"))}><Copy size={14} />Copy</button><button className="btn-primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

export default function Students() {
  useTitle("Students");
  const { can } = useAuth();
  const nav = useNavigate();
  const t = useToast();
  const { data: ref } = useFetch<any>("/public/reference");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [add, setAdd] = useState(false);
  const [creds, setCreds] = useState<any>(null);
  const [imp, setImp] = useState<any>(null);
  const [dups, setDups] = useState<any[] | null>(null);
  const [key, setKey] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const [f, setF] = useState<any>({ fullName: "", mobile: "", email: "", collegeId: "", prn: "" });

  const cols: Column<any>[] = [
    { key: "name", header: "Student", render: (s) => <div><p className="font-semibold">{s.profile?.fullName ?? s.user?.loginId}<DemoTag show={s.isDemo} /></p><p className="text-xs text-slate-400">{s.user?.loginId}{s.registrationId ? ` · ${s.registrationId}` : ""}</p></div> },
    { key: "mobile", header: "Mobile", render: (s) => s.profile?.mobile ?? "—" },
    { key: "college", header: "College", render: (s) => s.profile?.college?.name ?? "—" },
    { key: "prn", header: "PRN", render: (s) => s.profile?.prn ?? "—" },
    { key: "status", header: "Status", render: (s) => <div className="flex gap-1"><Badge status={s.status} />{s.user?.isActive === false && <Badge status="INACTIVE" />}</div> },
    { key: "apps", header: "Applications", render: (s) => s._count?.applications ?? 0 },
    { key: "date", header: "Joined", render: (s) => date(s.createdAt) },
  ];
  return (
    <>
      <PageHeader title="Students" subtitle="Search, filter and manage every registered student." actions={<>
        {can("students.export") && <><button className="btn-secondary" onClick={() => download("/admin/students/export" + qs({ ...filters, format: "xlsx" }), "students.xlsx").catch(t.err)}><FileSpreadsheet size={16} />Excel</button><button className="btn-secondary" onClick={() => download("/admin/students/export" + qs({ ...filters, format: "csv" }), "students.csv").catch(t.err)}><Download size={16} />CSV</button></>}
        <button className="btn-secondary" onClick={() => api.get("/admin/students/duplicates").then(setDups).catch(t.err)}><Users size={16} />Find duplicates</button>
        {can("students.create") && <><button className="btn-secondary" onClick={() => file.current?.click()}><Upload size={16} />Import Excel</button><button className="btn-primary" onClick={() => setAdd(true)}><Plus size={16} />Add student</button></>}
      </>} />
      <input ref={file} hidden type="file" accept=".xlsx" onChange={async (e) => {
        const fl = e.target.files?.[0]; if (!fl) return;
        const fd = new FormData(); fd.set("file", fl);
        try { setImp(await api.upload("/admin/students/import", fd)); setKey((k) => k + 1); } catch (er) { t.err(er); } finally { e.target.value = ""; }
      }} />
      <DataTable<any> endpoint="/admin/students" columns={cols} refreshKey={key} searchPlaceholder="Search name, mobile, PRN, email, registration ID…" onRow={(s) => nav(`/admin/students/${s.id}`)} extraParams={filters}
        toolbar={<>
          <select className="input w-auto" aria-label="College" onChange={(e) => setFilters({ ...filters, collegeId: e.target.value })}><option value="">College: All</option>{ref?.colleges.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select className="input w-auto" aria-label="Course" onChange={(e) => setFilters({ ...filters, courseId: e.target.value })}><option value="">Course: All</option>{ref?.courses.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select className="input w-auto" aria-label="Academic year" onChange={(e) => setFilters({ ...filters, academicYearId: e.target.value })}><option value="">Year: All</option>{ref?.academicYears.map((c: any) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          <select className="input w-auto" aria-label="Status" onChange={(e) => setFilters({ ...filters, status: e.target.value })}><option value="">Status: All</option><option value="DRAFT">Draft</option><option value="SUBMITTED">Submitted</option><option value="REGISTERED">Registered</option></select>
          <select className="input w-auto" aria-label="Scholarship status" onChange={(e) => setFilters({ ...filters, scholarshipStatus: e.target.value })}><option value="">Scholarship: All</option>{["NONE", "APPLIED", "UNDER_REVIEW", "APPROVED", "REJECTED", "AWARDED", "PAYMENT_RECEIVED"].map((s) => <option key={s} value={s}>{s === "NONE" ? "No application" : s.replace("_", " ").toLowerCase()}</option>)}</select>
          <input className="input w-36" placeholder="District" aria-label="District" onBlur={(e) => setFilters({ ...filters, district: e.target.value })} />
        </>} />
      <Modal open={add} onClose={() => setAdd(false)} title="Add student manually">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          const body: any = { ...f }; Object.keys(body).forEach((k) => body[k] === "" && delete body[k]);
          try { const r = await api.post("/admin/students", body); setAdd(false); setCreds(r); setKey((k) => k + 1); } catch (er) { t.err(er); }
        }}>
          <Field label="Full name"><input className="input" required value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Mobile"><input className="input" required pattern="[6-9][0-9]{9}" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></Field><Field label="Email"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field></div>
          <div className="grid grid-cols-2 gap-3"><Field label="College"><select className="input" value={f.collegeId} onChange={(e) => setF({ ...f, collegeId: e.target.value })}><option value="">Select…</option>{ref?.colleges.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field><Field label="PRN"><input className="input" value={f.prn} onChange={(e) => setF({ ...f, prn: e.target.value })} /></Field></div>
          <p className="text-xs text-slate-500">The student completes the remaining details and pays the fee from their own login.</p>
          <button className="btn-primary w-full">Create account</button>
        </form>
      </Modal>
      <Modal open={!!dups} onClose={() => setDups(null)} title="Possible duplicate students" wide>
        <p className="mb-3 text-sm text-slate-500">Students sharing the same name and date of birth. Review each pair; deactivate or delete the extra record from its profile.</p>
        {dups?.length === 0 && <p className="py-6 text-center text-sm text-slate-400">No likely duplicates found.</p>}
        <div className="space-y-3">{dups?.map((g) => <div key={g.key} className="rounded-xl border p-3 text-sm"><p className="font-semibold">{g.names[0]} <span className="font-normal text-slate-400">· {g.count} records</span></p><div className="mt-1 flex flex-wrap gap-2">{g.ids.map((id: string, i: number) => <Link key={id} to={`/admin/students/${id}`} onClick={() => setDups(null)} className="badge bg-brand-soft text-brand">Record {i + 1}</Link>)}</div></div>)}</div>
      </Modal>
      {creds && <TempPasswordNotice loginId={creds.loginId} tempPassword={creds.tempPassword} onClose={() => setCreds(null)} />}
      <Modal open={!!imp} onClose={() => setImp(null)} title="Import result" wide>
        {imp && <div className="space-y-3 text-sm">
          <p><b>{imp.created?.length ?? 0}</b> students created · <b>{imp.errors?.length ?? 0}</b> rows skipped / failed.</p>
          {imp.created?.length > 0 && <><p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Temporary passwords are shown only now. Copy them before closing.</p>
            <div className="max-h-52 overflow-auto rounded-lg border font-mono text-xs">{imp.created.map((c: any) => <div key={c.loginId} className="flex justify-between border-b px-3 py-1"><span>{c.fullName}</span><span>{c.loginId} / {c.tempPassword}</span></div>)}</div>
            <button className="btn-secondary" onClick={() => navigator.clipboard.writeText(imp.created.map((c: any) => `${c.fullName}\t${c.loginId}\t${c.tempPassword}`).join("\n")).then(() => t.ok("Copied"))}><Copy size={14} />Copy all</button></>}
          {imp.errors?.length > 0 && <div className="max-h-40 overflow-auto rounded-lg border text-xs">{imp.errors.map((s: any, i: number) => <div key={i} className="border-b px-3 py-1 text-red-700">Row {s.row}: {s.error}</div>)}</div>}
        </div>}
        <button className="btn-secondary mt-3" onClick={() => download("/admin/students/import-template", "student-import-template.xlsx").catch(t.err)}>Download template</button>
      </Modal>
    </>
  );
}
