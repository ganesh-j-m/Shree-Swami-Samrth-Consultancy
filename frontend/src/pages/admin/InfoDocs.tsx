import { useRef, useState } from "react";
import { Archive, Eye, FileUp, Plus, Replace, Send } from "lucide-react";
import { api, download } from "@/lib/api";
import { PreviewModal } from "@/lib/blob";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date } from "@/lib/format";
import { Badge, Empty, Field, Modal, PageHeader } from "@/components/ui";

export default function InfoDocs() {
  useTitle("Important documents");
  const t = useToast();
  const { data, reload, loading } = useFetch<any[]>("/admin/info-docs");
  const [add, setAdd] = useState(false);
  const [f, setF] = useState({ title: "", description: "", category: "INSTRUCTIONS", publish: true });
  const [file, setFile] = useState<File | null>(null);
  const [view, setView] = useState<any>(null);
  const rep = useRef<HTMLInputElement>(null), repId = useRef("");
  const create = async () => {
    if (!file) return t.err(new Error("Choose a PDF or image"));
    const fd = new FormData(); fd.set("title", f.title); fd.set("description", f.description); fd.set("category", f.category); fd.set("publish", String(f.publish)); fd.set("file", file);
    try { await api.upload("/admin/info-docs", fd); t.ok(f.publish ? "Published – students can see it now" : "Saved as draft"); setAdd(false); setFile(null); setF({ ...f, title: "", description: "" }); reload(); } catch (e) { t.err(e); }
  };
  const setStatus = async (d: any, status: string) => { try { await api.put(`/admin/info-docs/${d.id}`, { title: d.title, description: d.description, category: d.category, status }); reload(); } catch (e) { t.err(e); } };
  const replace = async (file?: File) => { if (!file) return; const fd = new FormData(); fd.set("file", file); try { const r = await api.upload(`/admin/info-docs/${repId.current}/replace`, fd); t.ok(`Replaced (version ${r.version})`); reload(); } catch (e) { t.err(e); } };
  return (
    <>
      <PageHeader title="Important documents & instructions" subtitle="Published documents appear to every registered student instantly." actions={<button className="btn-primary" onClick={() => setAdd(true)}><Plus size={16} />Upload document</button>} />
      <input ref={rep} type="file" className="hidden" accept="application/pdf,image/jpeg,image/png" onChange={(e) => { replace(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="card divide-y">
        {loading && <div className="skeleton m-4 h-16" />}
        {data?.length === 0 && <Empty text="No documents yet." />}
        {data?.map((d) => (
          <div key={d.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-[220px] flex-1"><p className="font-semibold">{d.title} <span className="text-xs text-slate-400">v{d.version}</span></p><p className="mr text-sm text-slate-500">{d.description}</p><p className="text-xs text-slate-400">{d.category} · {Math.round(d.sizeBytes / 1024)} KB · uploaded {date(d.createdAt)}</p></div>
            <Badge status={d.status === "PUBLISHED" ? "ACTIVE" : d.status === "ARCHIVED" ? "CLOSED" : "DRAFT"} label={d.status.toLowerCase()} />
            <button className="btn-secondary px-3 py-1.5" onClick={() => setView(d)}><Eye size={14} />Preview</button>
            <button className="btn-secondary px-3 py-1.5" onClick={() => { repId.current = d.id; rep.current?.click(); }}><Replace size={14} />Replace</button>
            {d.status !== "PUBLISHED" && <button className="btn-primary px-3 py-1.5" onClick={() => setStatus(d, "PUBLISHED")}><Send size={14} />Publish</button>}
            {d.status === "PUBLISHED" && <button className="btn-secondary px-3 py-1.5" onClick={() => setStatus(d, "ARCHIVED")}><Archive size={14} />Archive</button>}
            {d.status === "ARCHIVED" && <button className="btn-ghost px-3 py-1.5" onClick={() => setStatus(d, "DRAFT")}>Restore as draft</button>}
          </div>))}
      </div>
      <Modal open={add} onClose={() => setAdd(false)} title="Upload document">
        <div className="space-y-3">
          <Field label="Title *"><input className="input mr" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Description"><textarea className="input mr" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Type"><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{["INSTRUCTIONS", "SCHOLARSHIP_INFO", "DOCUMENT_REQUIREMENTS", "NOTICE", "GUIDELINES", "OTHER"].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <label className="btn-secondary cursor-pointer"><FileUp size={16} />{file ? file.name : "Choose PDF / image"}<input type="file" className="hidden" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.publish} onChange={(e) => setF({ ...f, publish: e.target.checked })} />Publish immediately to registered students</label>
          <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setAdd(false)}>Cancel</button><button className="btn-primary" disabled={f.title.trim().length < 3 || !file} onClick={create}>Save</button></div>
        </div>
      </Modal>
      {view && <PreviewModal path={`/admin/info-docs/${view.id}/file`} downloadPath={`/admin/info-docs/${view.id}/file`} title={view.title} onClose={() => setView(null)} />}
    </>
  );
}
