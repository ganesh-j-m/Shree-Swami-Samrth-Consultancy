import { useState } from "react";
import { KeyRound, Plus, UserPlus } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { date } from "@/lib/format";
import { api } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { Badge, DemoTag, ErrorBox, Field, Modal, PageHeader, Skeleton } from "@/components/ui";

export default function Colleges() {
  useTitle("Colleges");
  const t = useToast();
  const { data, loading, error, reload } = useFetch<any[]>("/admin/colleges");
  const { data: courses, reload: rc } = useFetch<any[]>("/admin/reference/courses");
  const { user } = useAuth();
  const isSuper = user?.role === "SUPER_ADMIN";
  const [f, setF] = useState<any>(null);
  const [lg, setLg] = useState<any>(null); // college whose logins are being managed
  const [logins, setLogins] = useState<any[]>([]);
  const [nl, setNl] = useState({ loginId: "", fullName: "", email: "", mobile: "" });
  const [temp, setTemp] = useState<string | null>(null);
  const openLogins = async (c: any) => { setLg(c); setTemp(null); setLogins(await api.get(`/admin/colleges/${c.id}/users`).catch(() => [])); };
  const refreshLogins = async () => setLogins(await api.get(`/admin/colleges/${lg.id}/users`).catch(() => []));
  const [course, setCourse] = useState("");
  if (error) return <ErrorBox message={error} retry={reload} />;
  return (
    <>
      <PageHeader title="Colleges" subtitle="Manage colleges and see college-wise totals." actions={<button className="btn-primary" onClick={() => setF({ name: "", university: "", district: "", state: "Maharashtra", isActive: true })}><Plus size={16} />Add college</button>} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px]"><thead className="bg-slate-50"><tr>{["College", "University", "District", "Agreement", "Students", "Registered", "Awarded", "Logins", "Status", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y">{loading ? <tr><td colSpan={10} className="p-4"><Skeleton /></td></tr> : data?.map((c) => (
            <tr key={c.id}><td className="td font-semibold">{c.name}<DemoTag show={c.isDemo} /></td><td className="td">{c.university}</td><td className="td">{c.district}</td><td className="td">{c.agreementDate ? date(c.agreementDate) : "—"}</td><td className="td">{c.students}</td><td className="td">{c.registered}</td><td className="td">{c.awarded}</td><td className="td">{c.logins ?? 0}</td><td className="td"><Badge status={c.isActive ? "ACTIVE" : "INACTIVE"} /></td><td className="td whitespace-nowrap text-right">{isSuper && <button className="btn-secondary mr-1 px-3 py-1.5" onClick={() => openLogins(c)}><KeyRound size={14} />Login</button>}<button className="btn-secondary px-3 py-1.5" onClick={() => setF({ ...c, agreementDate: c.agreementDate ? String(c.agreementDate).slice(0, 10) : "" })}>Edit</button></td></tr>))}</tbody></table>
      </div>
      <div className="card mt-6 p-5"><h3 className="mb-2 font-bold">Courses</h3><div className="mb-3 flex flex-wrap gap-2">{courses?.map((c) => <span key={c.id} className="badge bg-slate-100 text-slate-700">{c.name}</span>)}</div>
        <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); try { await api.post("/admin/reference/courses", { name: course }); setCourse(""); rc(); t.ok("Course added"); } catch (er) { t.err(er); } }}><input className="input max-w-xs" placeholder="New course name" value={course} onChange={(e) => setCourse(e.target.value)} required minLength={2} /><button className="btn-secondary">Add course</button></form></div>
      <Modal open={!!f} onClose={() => setF(null)} title={f?.id ? "Edit college" : "Add college"}>
        {f && <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const b = { name: f.name, university: f.university, district: f.district, state: f.state, isActive: f.isActive, contactPerson: f.contactPerson, contactEmail: f.contactEmail, contactPhone: f.contactPhone, agreementDate: f.agreementDate }; try { f.id ? await api.patch(`/admin/colleges/${f.id}`, b) : await api.post("/admin/colleges", b); t.ok("Saved"); setF(null); reload(); } catch (er) { t.err(er); } }}>
          <Field label="College name"><input className="input" required minLength={3} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="University"><input className="input" value={f.university ?? ""} onChange={(e) => setF({ ...f, university: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="District"><input className="input" value={f.district ?? ""} onChange={(e) => setF({ ...f, district: e.target.value })} /></Field><Field label="State"><input className="input" value={f.state ?? ""} onChange={(e) => setF({ ...f, state: e.target.value })} /></Field></div>
          <p className="label !mb-0 pt-1">Agreement with the consultancy</p>
          <div className="grid grid-cols-2 gap-3"><Field label="Contact person"><input className="input" value={f.contactPerson ?? ""} onChange={(e) => setF({ ...f, contactPerson: e.target.value })} /></Field><Field label="Agreement date"><input className="input" type="date" value={f.agreementDate ?? ""} onChange={(e) => setF({ ...f, agreementDate: e.target.value })} /></Field><Field label="Contact email"><input className="input" type="email" value={f.contactEmail ?? ""} onChange={(e) => setF({ ...f, contactEmail: e.target.value })} /></Field><Field label="Contact phone"><input className="input" value={f.contactPhone ?? ""} onChange={(e) => setF({ ...f, contactPhone: e.target.value })} /></Field></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />Active (shown in registration form)</label>
          <button className="btn-primary w-full">Save</button>
        </form>}
      </Modal>
      <Modal open={!!lg} onClose={() => setLg(null)} title={`College logins — ${lg?.name ?? ""}`} wide>
        {lg && <div className="space-y-4">
          <p className="text-sm text-slate-500">After signing an agreement, create a login for the college. It can see only this college's students and progress (never any payments). All the same data stays visible to you in the admin panel.</p>
          {temp && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><b>Temporary password (shown once):</b> <code className="select-all rounded bg-white px-2 py-0.5 font-mono">{temp}</code><br /><span className="text-xs text-amber-800">Share it securely. The college must change it at first login.</span></div>}
          <ul className="divide-y rounded-xl border">{logins.length === 0 && <li className="p-3 text-sm text-slate-400">No login created yet.</li>}{logins.map((u) => <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><span><b>{u.loginId}</b> · {u.fullName}<span className="block text-xs text-slate-400">Last login: {u.lastLoginAt ? date(u.lastLoginAt) : "never"}</span></span><span className="flex gap-1"><Badge status={u.isActive ? "ACTIVE" : "INACTIVE"} /><button className="btn-secondary px-2 py-1" onClick={() => api.post(`/admin/colleges/users/${u.id}/reset-password`).then((r) => { setTemp(r.tempPassword); t.ok("Password reset"); }).catch(t.err)}>Reset password</button><button className="btn-secondary px-2 py-1" onClick={() => api.patch(`/admin/colleges/users/${u.id}`, { isActive: !u.isActive }).then(() => { refreshLogins(); reload(); }).catch(t.err)}>{u.isActive ? "Disable" : "Enable"}</button></span></li>)}</ul>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); try { const r = await api.post(`/admin/colleges/${lg.id}/users`, { loginId: nl.loginId, fullName: nl.fullName, email: nl.email || undefined, mobile: nl.mobile || undefined }); setTemp(r.tempPassword); setNl({ loginId: "", fullName: "", email: "", mobile: "" }); t.ok("College login created"); refreshLogins(); reload(); } catch (er) { t.err(er); } }}>
            <Field label="Login ID (e.g. COLL-ABC)"><input className="input uppercase" required value={nl.loginId} onChange={(e) => setNl({ ...nl, loginId: e.target.value })} /></Field>
            <Field label="Contact person name"><input className="input" required value={nl.fullName} onChange={(e) => setNl({ ...nl, fullName: e.target.value })} /></Field>
            <Field label="Email (optional)"><input className="input" type="email" value={nl.email} onChange={(e) => setNl({ ...nl, email: e.target.value })} /></Field>
            <Field label="Mobile (optional)"><input className="input" value={nl.mobile} onChange={(e) => setNl({ ...nl, mobile: e.target.value })} /></Field>
            <button className="btn-primary sm:col-span-2"><UserPlus size={16} />Create college login</button>
          </form>
        </div>}
      </Modal>
    </>
  );
}
