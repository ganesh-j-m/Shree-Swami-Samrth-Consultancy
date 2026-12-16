import { useState } from "react";
import { Plus } from "lucide-react";
import { api } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { Badge, DemoTag, ErrorBox, Field, Modal, PageHeader, Skeleton } from "@/components/ui";

export default function Colleges() {
  useTitle("Colleges");
  const t = useToast();
  const { data, loading, error, reload } = useFetch<any[]>("/admin/colleges");
  const { data: courses, reload: rc } = useFetch<any[]>("/admin/reference/courses");
  const [f, setF] = useState<any>(null);
  const [course, setCourse] = useState("");
  if (error) return <ErrorBox message={error} retry={reload} />;
  return (
    <>
      <PageHeader title="Colleges" subtitle="Manage colleges and see college-wise totals." actions={<button className="btn-primary" onClick={() => setF({ name: "", university: "", district: "", state: "Maharashtra", isActive: true })}><Plus size={16} />Add college</button>} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px]"><thead className="bg-slate-50"><tr>{["College", "University", "District", "Students", "Registered", "Awarded", "Status", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y">{loading ? <tr><td colSpan={8} className="p-4"><Skeleton /></td></tr> : data?.map((c) => (
            <tr key={c.id}><td className="td font-semibold">{c.name}<DemoTag show={c.isDemo} /></td><td className="td">{c.university}</td><td className="td">{c.district}</td><td className="td">{c.students}</td><td className="td">{c.registered}</td><td className="td">{c.awarded}</td><td className="td"><Badge status={c.isActive ? "ACTIVE" : "INACTIVE"} /></td><td className="td text-right"><button className="btn-secondary px-3 py-1.5" onClick={() => setF(c)}>Edit</button></td></tr>))}</tbody></table>
      </div>
      <div className="card mt-6 p-5"><h3 className="mb-2 font-bold">Courses</h3><div className="mb-3 flex flex-wrap gap-2">{courses?.map((c) => <span key={c.id} className="badge bg-slate-100 text-slate-700">{c.name}</span>)}</div>
        <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); try { await api.post("/admin/reference/courses", { name: course }); setCourse(""); rc(); t.ok("Course added"); } catch (er) { t.err(er); } }}><input className="input max-w-xs" placeholder="New course name" value={course} onChange={(e) => setCourse(e.target.value)} required minLength={2} /><button className="btn-secondary">Add course</button></form></div>
      <Modal open={!!f} onClose={() => setF(null)} title={f?.id ? "Edit college" : "Add college"}>
        {f && <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const b = { name: f.name, university: f.university, district: f.district, state: f.state, isActive: f.isActive }; try { f.id ? await api.patch(`/admin/colleges/${f.id}`, b) : await api.post("/admin/colleges", b); t.ok("Saved"); setF(null); reload(); } catch (er) { t.err(er); } }}>
          <Field label="College name"><input className="input" required minLength={3} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="University"><input className="input" value={f.university ?? ""} onChange={(e) => setF({ ...f, university: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="District"><input className="input" value={f.district ?? ""} onChange={(e) => setF({ ...f, district: e.target.value })} /></Field><Field label="State"><input className="input" value={f.state ?? ""} onChange={(e) => setF({ ...f, state: e.target.value })} /></Field></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />Active (shown in registration form)</label>
          <button className="btn-primary w-full">Save</button>
        </form>}
      </Modal>
    </>
  );
}
