import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Eye, FileUp, Loader2, Replace, Trash2, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";
import { PreviewModal } from "@/lib/blob";
import { useToast } from "@/lib/toast";
import { Badge, Confirm } from "@/components/ui";

const MAX = 300 * 1024;
const LABEL: Record<string, string> = { NOT_UPLOADED: "Not uploaded", UPLOADED: "Uploaded", UNDER_VERIFICATION: "Under verification", APPROVED: "Approved", REJECTED: "Rejected", REUPLOAD_REQUIRED: "Re-upload required" };
const TONE: Record<string, string> = { NOT_UPLOADED: "DRAFT", UPLOADED: "SUBMITTED", UNDER_VERIFICATION: "UNDER_REVIEW", APPROVED: "APPROVED", REJECTED: "REJECTED", REUPLOAD_REQUIRED: "REJECTED" };

/** Magic-number check so an obviously wrong file is stopped before upload (the server repeats this on the real content). */
async function sniff(f: File): Promise<string | null> {
  const b = new Uint8Array(await f.slice(0, 8).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf";
  return null;
}

function Slot({ s, locked, onChanged }: { s: any; locked: boolean; onChanged(): void }) {
  const t = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(s.suggestedName as string);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [view, setView] = useState(false);
  const [rm, setRm] = useState(false);
  const d = s.document;
  const canChange = !locked || s.status === "REJECTED" || s.status === "REUPLOAD_REQUIRED";
  useEffect(() => setName(s.suggestedName), [s.suggestedName]);

  async function pick(f?: File) {
    if (!f) return;
    setErr("");
    if (f.size > MAX) return setErr(`File is ${(f.size / 1024).toFixed(0)} KB. Maximum allowed is 300 KB – scan again at lower quality.`);
    const kind = await sniff(f);
    if (!kind) return setErr("This is not a real PDF, JPG or PNG file.");
    if (s.formats === "JPG, PNG" && kind === "pdf") return setErr("Passport photo must be JPG or PNG.");
    setBusy(true);
    try {
      const fd = new FormData();
      const base = name.replace(/\.[A-Za-z0-9]+$/, "");
      fd.set("fileName", `${base || "document"}.${kind}`);
      fd.set("file", f);
      await api.upload(`/student/flow/documents/${s.key}`, fd);
      t.ok(`${s.label} uploaded`); onChanged();
    } catch (e: any) { setErr(e.message ?? "Upload failed"); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  }
  async function remove() {
    try { await api.del(`/student/flow/documents/${s.key}`); setRm(false); onChanged(); } catch (e) { t.err(e); }
  }
  return (
    <div className={`rounded-xl border p-3 ${s.status === "REJECTED" || s.status === "REUPLOAD_REQUIRED" ? "border-red-300 bg-red-50/40" : d ? "border-emerald-200 bg-emerald-50/30" : "border-slate-200"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="font-semibold">{s.label}{s.required ? <span className="text-red-500"> *</span> : <span className="ml-1 text-xs font-normal text-slate-400">(optional)</span>}</p>
          <p className="text-xs text-slate-500">{s.formats} · max 300 KB{s.hint ? ` · ${s.hint}` : ""}</p></div>
        <div className="flex shrink-0 items-center gap-1">{d && (s.status === "APPROVED" || s.status === "UPLOADED" || s.status === "UNDER_VERIFICATION") && <CheckCircle2 size={18} className="text-emerald-600" aria-label="valid" />}<Badge status={TONE[s.status]} label={LABEL[s.status]} /></div>
      </div>
      {d ? (
        <p className="mt-2 truncate text-sm"><span className="font-medium">{d.name}</span> <span className="text-slate-400">· {d.sizeKb} KB · v{d.version}</span></p>
      ) : canChange && (
        <div className="mt-2"><label className="label" htmlFor={"n_" + s.key}>File name (you may edit)</label><input id={"n_" + s.key} className="input py-1.5 text-sm" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
      )}
      {d?.remarks && (s.status === "REJECTED" || s.status === "REUPLOAD_REQUIRED") && <p className="mt-2 flex gap-1 text-sm text-red-700"><TriangleAlert size={16} className="mt-0.5 shrink-0" />{d.remarks}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <input ref={input} type="file" className="hidden" accept={s.formats === "JPG, PNG" ? "image/jpeg,image/png" : "application/pdf,image/jpeg,image/png"} onChange={(e) => pick(e.target.files?.[0])} />
      <div className="mt-2 flex flex-wrap gap-2">
        {!d && canChange && <button className="btn-primary px-3 py-1.5" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp size={14} />}Upload</button>}
        {d && <button className="btn-secondary px-3 py-1.5" onClick={() => setView(true)}><Eye size={14} />Preview</button>}
        {d && canChange && <button className="btn-secondary px-3 py-1.5" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Replace size={14} />}Replace</button>}
        {d && canChange && s.status !== "APPROVED" && <button className="btn-ghost px-3 py-1.5 text-red-600" onClick={() => setRm(true)}><Trash2 size={14} />Remove</button>}
      </div>
      {view && d && <PreviewModal path={`/student/flow/documents/${d.id}/file`} downloadPath={`/student/flow/documents/${d.id}/file`} title={d.name} onClose={() => setView(false)} />}
      <Confirm open={rm} onClose={() => setRm(false)} onConfirm={remove} danger title="Remove this document?" text="You can upload it again. The earlier file stays in your history." />
    </div>
  );
}

export function Documents({ onChanged }: { onChanged(): void | Promise<void> }) {
  const t = useToast();
  const [data, setData] = useState<any>(null);
  const load = () => api.get("/student/flow/documents").then(setData).catch(t.err);
  useEffect(() => { load(); }, []);
  const changed = async () => { await load(); await onChanged(); };
  if (!data) return <div className="skeleton h-40" />;
  const sum = data.summary;
  return (
    <div className="space-y-4">
      <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-sm">
        <p className="mb-1 font-extrabold text-amber-900">VERY IMPORTANT:</p>
        <ol className="list-decimal space-y-1 pl-5 text-amber-900">
          <li>Scan the original document below 300 KB.</li>
          <li>Save the document using the correct nomenclature. Example: <b>Rohit Patil_10th Mark memo</b>.</li>
          <li className="mr">टीप :- सदर कागदपत्रे आणीबाणी संगणक मधून स्कॅन करून घेणे (कॉलेज गेट).</li>
        </ol>
      </div>
      <div className="flex flex-wrap gap-3 text-sm"><span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-700">{sum.uploaded} of {sum.requiredTotal} mandatory uploaded</span><span className="rounded-full bg-amber-50 px-3 py-1 font-semibold text-amber-700">{sum.pending} pending</span><span className="rounded-full bg-sky-50 px-3 py-1 font-semibold text-sky-700">{sum.approved} approved</span>{sum.rejected.length > 0 && <span className="rounded-full bg-red-50 px-3 py-1 font-semibold text-red-700">{sum.rejected.length} need re-upload</span>}</div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round((sum.uploaded / sum.requiredTotal) * 100)}%` }} /></div>
      {data.locked && <p className="text-xs text-slate-500">Your application is submitted. Only documents the Admin rejected can be replaced.</p>}
      <div className="grid gap-3 md:grid-cols-2">{data.slots.map((s: any) => <Slot key={s.key} s={s} locked={data.locked} onChanged={changed} />)}</div>
    </div>
  );
}
