import { useState } from "react";
import { Plus, KeyRound, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { dateTime } from "@/lib/format";
import { Badge, Confirm, ErrorBox, Field, Modal, PageHeader, Skeleton } from "@/components/ui";
import { TempPasswordNotice } from "./Students";

export default function Staff() {
  useTitle("Staff & permissions");
  const t = useToast();
  const { data, loading, error, reload } = useFetch<any[]>("/admin/staff");
  const { data: perms } = useFetch<any[]>("/admin/staff/permissions");
  const { data: ref } = useFetch<any>("/public/reference");
  const [f, setF] = useState<any>(null);
  const [creds, setCreds] = useState<any>(null);
  const [reset, setReset] = useState<any>(null);
  if (error) return <ErrorBox message={error} retry={reload} />;
  const toggle = (arr: any[], v: any) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const b: any = { fullName: f.fullName, email: f.email || undefined, mobile: f.mobile || undefined, permissions: f.permissions, collegeScope: f.collegeScope };
    try {
      if (f.id) { await api.patch(`/admin/staff/${f.id}`, { ...b, email: f.email || null, mobile: f.mobile || null }); t.ok("Saved"); }
      else { const r = await api.post("/admin/staff", { ...b, loginId: f.loginId }); setCreds({ loginId: r.loginId, tempPassword: r.tempPassword }); }
      setF(null); reload();
    } catch (er) { t.err(er); }
  }
  return (
    <>
      <PageHeader title="Staff & permissions" subtitle="Create staff accounts and choose exactly what each person can do. Permissions are enforced on the server." actions={<button className="btn-primary" onClick={() => setF({ loginId: "", fullName: "", email: "", mobile: "", permissions: ["students.view"], collegeScope: [] })}><Plus size={16} />New staff account</button>} />
      <div className="card overflow-x-auto"><table className="w-full min-w-[700px]"><thead className="bg-slate-50"><tr>{["Staff", "Permissions", "College scope", "Last login", "Status", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
        <tbody className="divide-y">{loading ? <tr><td colSpan={6} className="p-4"><Skeleton /></td></tr> : data?.map((u) => (
          <tr key={u.id}><td className="td"><p className="font-semibold">{u.fullName}</p><p className="text-xs text-slate-400">{u.loginId}</p></td>
            <td className="td text-xs">{u.permissions.length} of {perms?.length ?? 16}</td>
            <td className="td text-xs">{u.collegeScope.length ? `${u.collegeScope.length} college(s)` : "All"}</td>
            <td className="td text-xs">{dateTime(u.lastLoginAt)}</td><td className="td"><Badge status={u.isActive ? "ACTIVE" : "INACTIVE"} /></td>
            <td className="td"><div className="flex justify-end gap-1"><button className="btn-secondary px-3 py-1.5" onClick={() => setF({ ...u, email: u.email ?? "", mobile: u.mobile ?? "" })}><ShieldCheck size={14} />Edit</button><button className="btn-ghost p-2" aria-label="Reset password" onClick={() => setReset(u)}><KeyRound size={15} /></button><button className="btn-ghost px-3 text-xs" onClick={() => api.patch(`/admin/staff/${u.id}`, { isActive: !u.isActive }).then(reload).catch(t.err)}>{u.isActive ? "Disable" : "Enable"}</button></div></td></tr>))}</tbody></table>
        {data?.length === 0 && <p className="p-6 text-center text-sm text-slate-400">No staff accounts yet.</p>}
      </div>
      <Modal open={!!f} onClose={() => setF(null)} title={f?.id ? `Edit ${f.loginId}` : "New staff account"} wide>
        {f && <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {!f.id && <Field label="Login ID" hint="e.g. ADMIN002"><input className="input uppercase" required value={f.loginId} onChange={(e) => setF({ ...f, loginId: e.target.value })} /></Field>}
            <Field label="Full name"><input className="input" required value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
            <Field label="Email"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Mobile"><input className="input" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></Field>
          </div>
          <div><div className="mb-1 flex items-center justify-between"><p className="label !mb-0">Module permissions</p><span className="flex gap-2 text-xs font-semibold"><button type="button" className="text-brand" onClick={() => setF({ ...f, permissions: perms?.map((p) => p.code) ?? [] })}>Full access (select all)</button><button type="button" className="text-slate-500" onClick={() => setF({ ...f, permissions: [] })}>Clear</button></span></div><div className="grid gap-1 sm:grid-cols-2">{perms?.map((p) => <label key={p.code} className="flex items-start gap-2 rounded-lg border p-2 text-sm"><input type="checkbox" className="mt-1" checked={f.permissions.includes(p.code)} onChange={() => setF({ ...f, permissions: toggle(f.permissions, p.code) })} /><span><b>{p.code}</b><br /><span className="text-xs text-slate-500">{p.description}</span></span></label>)}</div>
            <p className="mt-1 text-xs text-slate-500">Super-Admin-only actions (staff, settings, refunds, offline payments, final award approval) can never be granted.</p></div>
          <div><p className="label">Restrict to colleges (none selected = all)</p><div className="flex flex-wrap gap-2">{ref?.colleges.map((c: any) => <label key={c.id} className={`badge cursor-pointer ${f.collegeScope.includes(c.id) ? "bg-brand text-white" : "bg-slate-100"}`}><input type="checkbox" hidden checked={f.collegeScope.includes(c.id)} onChange={() => setF({ ...f, collegeScope: toggle(f.collegeScope, c.id) })} />{c.name}</label>)}</div></div>
          <button className="btn-primary w-full">{f.id ? "Save changes" : "Create account"}</button>
        </form>}
      </Modal>
      <Confirm open={!!reset} onClose={() => setReset(null)} title="Reset password?" text={`Generate a new temporary password for ${reset?.loginId}. They are signed out everywhere.`} onConfirm={() => api.post(`/admin/staff/${reset.id}/reset-password`).then((r) => { setCreds({ loginId: reset.loginId, tempPassword: r.tempPassword }); setReset(null); }).catch(t.err)} />
      {creds && <TempPasswordNotice {...creds} onClose={() => setCreds(null)} />}
    </>
  );
}
