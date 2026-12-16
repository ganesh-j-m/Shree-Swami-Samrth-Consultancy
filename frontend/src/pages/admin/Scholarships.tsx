import { useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date, inr, title } from "@/lib/format";
import { Badge, Column, Confirm, DataTable, DemoTag, Field, Modal, PageHeader } from "@/components/ui";

const CATS = ["PRIVATE", "COLLEGE", "CORPORATE", "MERIT_BASED", "NEED_BASED", "INSTITUTIONAL"];
const blank = { name: "", provider: "", category: "PRIVATE", eligibility: "", requiredDocuments: "", deadline: "", amount: "", seats: "", terms: "", applicationLink: "", status: "ACTIVE", notifyStudents: false };

export default function Scholarships() {
  useTitle("Scholarships");
  const { can } = useAuth();
  const t = useToast();
  const manage = can("scholarships.manage");
  const [f, setF] = useState<any>(null);
  const [del, setDel] = useState<any>(null);
  const [key, setKey] = useState(0);
  const { data: years } = useFetch<any[]>("/admin/reference/academic-years");

  const cols: Column<any>[] = [
    { key: "name", header: "Scholarship", render: (s) => <div><p className="font-semibold">{s.name}<DemoTag show={s.isDemo} /></p><p className="text-xs text-slate-400">{s.provider}</p></div> },
    { key: "category", header: "Category", render: (s) => title(s.category) },
    { key: "amount", header: "Amount", render: (s) => (s.amount ? inr(s.amount) : "—") },
    { key: "deadline", header: "Deadline", render: (s) => date(s.deadline) },
    { key: "apps", header: "Applications", render: (s) => s._count?.applications ?? 0 },
    { key: "status", header: "Status", render: (s) => <Badge status={s.status} /> },
    ...(manage ? [{ key: "x", header: "", render: (s: any) => <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}><button aria-label="Edit" className="btn-ghost p-2" onClick={() => setF({ ...blank, ...s, deadline: s.deadline?.slice(0, 10) ?? "", amount: s.amount ?? "", seats: s.seats ?? "", terms: s.terms ?? "", applicationLink: s.applicationLink ?? "", requiredDocuments: (s.requiredDocuments ?? []).join(", "), notifyStudents: false })}><Pencil size={15} /></button><button aria-label="Delete" className="btn-ghost p-2 text-red-600" onClick={() => setDel(s)}><Trash2 size={15} /></button></div> }] : []),
  ];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const b: any = { name: f.name, provider: f.provider, category: f.category, eligibility: f.eligibility, status: f.status, terms: f.terms, applicationLink: f.applicationLink, deadline: f.deadline, amount: f.amount, seats: f.seats, academicYearId: f.academicYearId,
      requiredDocuments: String(f.requiredDocuments).split(",").map((x) => x.trim()).filter(Boolean), notifyStudents: !f.id && f.notifyStudents };
    try { f.id ? await api.patch(`/admin/scholarships/${f.id}`, b) : await api.post("/admin/scholarships", b); t.ok("Saved"); setF(null); setKey((k) => k + 1); } catch (er) { t.err(er); }
  }
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  return (
    <>
      <PageHeader title="Scholarships" subtitle="Opportunities students can see and apply for." actions={manage && <button className="btn-primary" onClick={() => setF({ ...blank })}><Plus size={16} />New scholarship</button>} />
      <DataTable<any> endpoint="/admin/scholarships" columns={cols} refreshKey={key} searchPlaceholder="Search name or provider…" filters={[{ key: "status", label: "Status", options: [["ACTIVE", "Active"], ["CLOSED", "Closed"], ["UPCOMING", "Upcoming"]] }, { key: "category", label: "Category", options: CATS.map((c) => [c, title(c)]) }]} />
      <Modal open={!!f} onClose={() => setF(null)} title={f?.id ? "Edit scholarship" : "New scholarship"} wide>
        {f && <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
          <div className="sm:col-span-2"><Field label="Name"><input className="input" required minLength={3} value={f.name} onChange={set("name")} /></Field></div>
          <Field label="Provider / organisation"><input className="input" required value={f.provider} onChange={set("provider")} /></Field>
          <Field label="Category"><select className="input" value={f.category} onChange={set("category")}>{CATS.map((c) => <option key={c} value={c}>{title(c)}</option>)}</select></Field>
          <div className="sm:col-span-2"><Field label="Eligibility criteria"><textarea className="input" rows={2} required value={f.eligibility} onChange={set("eligibility")} /></Field></div>
          <div className="sm:col-span-2"><Field label="Required documents" hint="Comma separated"><input className="input" value={f.requiredDocuments} onChange={set("requiredDocuments")} /></Field></div>
          <Field label="Application deadline"><input className="input" type="date" value={f.deadline} onChange={set("deadline")} /></Field>
          <Field label="Amount (₹)"><input className="input" type="number" min={0} value={f.amount} onChange={set("amount")} /></Field>
          <Field label="Available seats"><input className="input" type="number" min={1} value={f.seats} onChange={set("seats")} /></Field>
          <Field label="Status"><select className="input" value={f.status} onChange={set("status")}><option value="ACTIVE">Active</option><option value="UPCOMING">Upcoming</option><option value="CLOSED">Closed</option></select></Field>
          <Field label="Academic year"><select className="input" value={f.academicYearId ?? ""} onChange={set("academicYearId")}><option value="">—</option>{years?.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</select></Field>
          <Field label="Official application link"><input className="input" type="url" value={f.applicationLink} onChange={set("applicationLink")} placeholder="https://" /></Field>
          <div className="sm:col-span-2"><Field label="Terms & conditions"><textarea className="input" rows={2} value={f.terms} onChange={set("terms")} /></Field></div>
          {!f.id && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.notifyStudents} onChange={set("notifyStudents")} />Notify registered students about this new scholarship</label>}
          <button className="btn-primary sm:col-span-2">Save scholarship</button>
        </form>}
      </Modal>
      <Confirm danger open={!!del} onClose={() => setDel(null)} title="Delete scholarship?" text="It is hidden from students. Existing applications and awards are kept." onConfirm={() => api.del(`/admin/scholarships/${del.id}`).then(() => { setDel(null); setKey((k) => k + 1); t.ok("Deleted"); }).catch(t.err)} />
    </>
  );
}
