import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { Field } from "@/components/ui";

const SECTIONS: [string, string][] = [["stats", "Live numbers"], ["about", "About (mission & vision)"], ["founder", "Founder message"], ["services", "Services"], ["how", "How it works"], ["categories", "Category strip"], ["notices", "Notices & updates"], ["stories", "Success stories & testimonials"], ["faq", "FAQ"], ["contact", "Contact form"]];
const ICONS = ["search", "file", "chart", "badge", "users", "award", "bell", "school", "trophy", "star"];

function move<T>(arr: T[], i: number, d: number) { const n = [...arr]; const j = i + d; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return n; }

/** Super Admin → Settings → Website control. Everything on the public landing page is edited here; no code changes needed. */
export default function WebsiteControl({ v, setV, save }: { v: any; setV: (x: any) => void; save: () => void }) {
  const t = useToast();
  const [photoKey, setPhotoKey] = useState(0);
  const set = (k: string, val: any) => setV({ ...v, [k]: val });
  const list = (k: string, i: number, field: string, val: any) => { const n = [...v[k]]; n[i] = { ...n[i], [field]: val }; set(k, n); };
  const Row = ({ k, i, children }: { k: string; i: number; children: React.ReactNode }) => (
    <div className="rounded-xl border p-3"><div className="space-y-2">{children}</div>
      <div className="mt-2 flex gap-3 text-xs"><button type="button" onClick={() => set(k, move(v[k], i, -1))} aria-label="Move up"><ArrowUp size={14} /></button><button type="button" onClick={() => set(k, move(v[k], i, 1))} aria-label="Move down"><ArrowDown size={14} /></button><button type="button" className="ml-auto flex items-center gap-1 text-red-600" onClick={() => set(k, v[k].filter((_: any, j: number) => j !== i))}><Trash2 size={14} />Remove</button></div></div>
  );
  const H = ({ children }: { children: React.ReactNode }) => <h3 className="border-b pb-1 pt-3 text-sm font-bold text-navy">{children}</h3>;
  const txt = (k: string, label: string, area = false) => <Field label={label}>{area ? <textarea className="input" rows={3} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} /> : <input className="input" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} />}</Field>;

  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-800">Changes appear on the public website within about 30 seconds of saving. Money amounts are never shown on the public site.</p>

      <H>Announcement banner</H>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.announcement.enabled} onChange={(e) => set("announcement", { ...v.announcement, enabled: e.target.checked })} />Show banner at the top of the website</label>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Banner text"><input className="input" maxLength={200} value={v.announcement.text} onChange={(e) => set("announcement", { ...v.announcement, text: e.target.value })} /></Field><Field label="Link (optional)"><input className="input" value={v.announcement.link} onChange={(e) => set("announcement", { ...v.announcement, link: e.target.value })} /></Field></div>

      <H>Hero</H>
      {txt("heroTitle", "Headline")}{txt("heroSubtitle", "Sub-text", true)}
      <div className="grid gap-3 sm:grid-cols-2">{txt("heroPrimaryCta", "Main button label")}{txt("heroSecondaryCta", "Second button label")}</div>

      <H>Show / hide sections</H>
      <div className="grid gap-2 sm:grid-cols-2">{SECTIONS.map(([k, l]) => <label key={k} className="flex items-center gap-2 rounded-lg border p-2 text-sm"><input type="checkbox" checked={v.sections[k] !== false} onChange={(e) => set("sections", { ...v.sections, [k]: e.target.checked })} />{l}</label>)}</div>

      <H>Founder message</H>
      <div className="grid gap-3 sm:grid-cols-2">{txt("founderName", "Founder name")}{txt("founderTitle", "Title")}</div>
      {txt("founderMessage", "Message (max 1500 characters)", true)}
      <div className="flex items-center gap-4"><img key={photoKey} src={`/api/public/founder-photo?v=${photoKey}`} alt="" className="h-20 w-16 rounded-lg bg-slate-100 object-cover" onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} onLoad={(e) => ((e.target as HTMLImageElement).style.visibility = "visible")} />
        <Field label="Founder photo (JPG/PNG)"><input type="file" accept="image/png,image/jpeg" className="input" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.set("file", f); try { await api.upload("/admin/settings/founder-photo", fd); t.ok("Photo updated"); setPhotoKey(Date.now()); } catch (er) { t.err(er); } }} /></Field></div>

      <H>About</H>{txt("mission", "Mission", true)}{txt("vision", "Vision", true)}

      <H>Services</H>
      {v.services.map((x: any, i: number) => <Row key={i} k="services" i={i}><div className="grid gap-2 sm:grid-cols-[1fr_140px]"><input className="input" placeholder="Title" value={x.title} onChange={(e) => list("services", i, "title", e.target.value)} /><select className="input" value={x.icon} onChange={(e) => list("services", i, "icon", e.target.value)}>{ICONS.map((ic) => <option key={ic}>{ic}</option>)}</select></div><textarea className="input" rows={2} placeholder="Description" value={x.desc} onChange={(e) => list("services", i, "desc", e.target.value)} /></Row>)}
      <button type="button" className="btn-secondary" onClick={() => set("services", [...v.services, { title: "", desc: "", icon: "star" }])}><Plus size={14} />Add service</button>

      <H>How it works (steps)</H>
      {v.steps.map((x: any, i: number) => <Row key={i} k="steps" i={i}><input className="input" placeholder="Step title" value={x.title} onChange={(e) => list("steps", i, "title", e.target.value)} /><textarea className="input" rows={2} placeholder="Description" value={x.desc} onChange={(e) => list("steps", i, "desc", e.target.value)} /></Row>)}
      <button type="button" className="btn-secondary" onClick={() => set("steps", [...v.steps, { title: "", desc: "" }])}><Plus size={14} />Add step</button>

      <H>Scrolling category strip</H>
      <div className="flex flex-wrap gap-2">{v.categories.map((c: string, i: number) => <span key={i} className="flex items-center gap-1 rounded-full bg-orange-50 py-1 pl-3 pr-1 text-sm"><input className="w-28 bg-transparent outline-none" value={c} onChange={(e) => { const n = [...v.categories]; n[i] = e.target.value; set("categories", n); }} /><button type="button" aria-label="Remove" className="rounded-full p-1 hover:bg-orange-100" onClick={() => set("categories", v.categories.filter((_: any, j: number) => j !== i))}><Trash2 size={12} /></button></span>)}<button type="button" className="btn-secondary px-3 py-1" onClick={() => set("categories", [...v.categories, "New"])}><Plus size={14} />Add</button></div>

      <H>Notices & updates</H>
      {v.notices.map((x: any, i: number) => <Row key={i} k="notices" i={i}><div className="grid gap-2 sm:grid-cols-[1fr_140px]"><input className="input" placeholder="Title" value={x.title} onChange={(e) => list("notices", i, "title", e.target.value)} /><input className="input" placeholder="Date (e.g. 20 Dec 2026)" value={x.date} onChange={(e) => list("notices", i, "date", e.target.value)} /></div><textarea className="input" rows={2} placeholder="Text" value={x.text} onChange={(e) => list("notices", i, "text", e.target.value)} /><input className="input" placeholder="Link (optional)" value={x.link} onChange={(e) => list("notices", i, "link", e.target.value)} /></Row>)}
      <button type="button" className="btn-secondary" onClick={() => set("notices", [{ title: "", text: "", date: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }), link: "" }, ...v.notices])}><Plus size={14} />Add notice</button>

      <H>FAQ</H>
      {v.faq.map((q: any, i: number) => <Row key={i} k="faq" i={i}><input className="input" placeholder="Question" value={q.q} onChange={(e) => list("faq", i, "q", e.target.value)} /><textarea className="input" rows={2} placeholder="Answer" value={q.a} onChange={(e) => list("faq", i, "a", e.target.value)} /></Row>)}
      <button type="button" className="btn-secondary" onClick={() => set("faq", [...v.faq, { q: "", a: "" }])}><Plus size={14} />Add FAQ</button>

      <H>SEO & footer</H>
      {txt("seoTitle", "Browser title")}{txt("seoDescription", "Search description", true)}{txt("footerText", "Extra footer text", true)}
      <button className="btn-primary sticky bottom-3 w-full shadow-lg sm:w-auto" onClick={save}>Save website changes</button>
    </div>
  );
}
