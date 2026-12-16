import { useState } from "react";
import { api } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date, dateTime } from "@/lib/format";
import { Badge, DemoTag, Empty, Field, PageHeader } from "@/components/ui";

export default function Content() {
  useTitle("Website content");
  const t = useToast();
  const [tab, setTab] = useState("stories");
  const stories = useFetch<any[]>("/admin/content/stories");
  const tms = useFetch<any[]>("/admin/content/testimonials");
  const msgs = useFetch<any>("/admin/content/messages");
  const awards = useFetch<any[]>("/admin/content/story-candidates");
  const [s, setS] = useState({ awardId: "", story: "" });
  const [m, setM] = useState({ name: "", role: "", content: "" });
  const eligible = awards.data ?? [];

  const toggle = (path: string, id: string, isPublished: boolean, reload: () => void) => api.patch(`${path}/${id}`, { isPublished }).then(reload).catch(t.err);
  return (
    <>
      <PageHeader title="Website content" subtitle="Success stories need an approved award and the student's consent. Nothing is shown publicly until published." />
      <div className="mb-4 flex gap-2">{[["stories", "Success stories"], ["testimonials", "Testimonials"], ["messages", "Enquiries"]].map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={tab === k ? "btn-primary" : "btn-secondary"}>{l}</button>)}</div>

      {tab === "stories" && <div className="grid gap-6 lg:grid-cols-2">
        <form className="card space-y-3 p-5" onSubmit={async (e) => { e.preventDefault(); try { await api.post("/admin/content/stories", s); t.ok("Story created (unpublished)"); setS({ awardId: "", story: "" }); stories.reload(); } catch (er) { t.err(er); } }}>
          <h3 className="font-bold">New story</h3>
          <Field label="Verified award" hint="Only approved awards of students who gave consent can be featured."><select className="input" required value={s.awardId} onChange={(e) => setS({ ...s, awardId: e.target.value })}><option value="">Select…</option>{eligible.map((a: any) => <option key={a.id} value={a.id}>{a.application?.student?.profile?.fullName} — {a.application?.scholarship?.name}</option>)}</select></Field>
          <Field label="Story (20–1500 characters)"><textarea className="input" rows={4} required minLength={20} maxLength={1500} value={s.story} onChange={(e) => setS({ ...s, story: e.target.value })} /></Field>
          <button className="btn-primary">Create</button>
        </form>
        <div className="space-y-3">{stories.data?.length === 0 && <Empty text="No stories yet." />}{stories.data?.map((x) => <div key={x.id} className="card p-4 text-sm"><p className="line-clamp-3">{x.story}<DemoTag show={x.isDemo} /></p><div className="mt-2 flex items-center justify-between"><span className="text-xs text-slate-400">{date(x.createdAt)}</span><button className={x.isPublished ? "btn-secondary px-3 py-1" : "btn-primary px-3 py-1"} onClick={() => toggle("/admin/content/stories", x.id, !x.isPublished, stories.reload)}>{x.isPublished ? "Unpublish" : "Publish"}</button></div></div>)}</div>
      </div>}

      {tab === "testimonials" && <div className="grid gap-6 lg:grid-cols-2">
        <form className="card space-y-3 p-5" onSubmit={async (e) => { e.preventDefault(); try { await api.post("/admin/content/testimonials", { ...m, isPublished: false }); t.ok("Added (unpublished)"); setM({ name: "", role: "", content: "" }); tms.reload(); } catch (er) { t.err(er); } }}>
          <h3 className="font-bold">New testimonial</h3><p className="text-xs text-slate-500">Only add real feedback from a person who agreed to be quoted.</p>
          <Field label="Name"><input className="input" required value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} /></Field>
          <Field label="Role / college"><input className="input" value={m.role} onChange={(e) => setM({ ...m, role: e.target.value })} /></Field>
          <Field label="Testimonial"><textarea className="input" rows={3} required minLength={10} value={m.content} onChange={(e) => setM({ ...m, content: e.target.value })} /></Field>
          <button className="btn-primary">Add</button>
        </form>
        <div className="space-y-3">{tms.data?.map((x) => <div key={x.id} className="card p-4 text-sm"><p>“{x.content}”</p><div className="mt-2 flex items-center justify-between"><span className="font-semibold">{x.name}<DemoTag show={x.isDemo} /></span><button className={x.isPublished ? "btn-secondary px-3 py-1" : "btn-primary px-3 py-1"} onClick={() => toggle("/admin/content/testimonials", x.id, !x.isPublished, tms.reload)}>{x.isPublished ? "Unpublish" : "Publish"}</button></div></div>)}</div>
      </div>}

      {tab === "messages" && <div className="card divide-y">{!msgs.data?.items?.length && <Empty text="No enquiries." />}{msgs.data?.items?.map((x: any) => (
        <div key={x.id} className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm"><div><p className="font-semibold">{x.name} <span className="font-normal text-slate-500">· {x.email}{x.mobile ? ` · ${x.mobile}` : ""}</span></p><p className="mt-1 whitespace-pre-line">{x.message}</p><p className="mt-1 text-xs text-slate-400">{dateTime(x.createdAt)}</p></div>
          <button className={x.handled ? "btn-secondary" : "btn-primary"} onClick={() => api.patch(`/admin/content/messages/${x.id}`, { handled: !x.handled }).then(msgs.reload).catch(t.err)}>{x.handled ? <Badge status="VERIFIED" label="Handled" /> : "Mark handled"}</button></div>))}</div>}
    </>
  );
}
