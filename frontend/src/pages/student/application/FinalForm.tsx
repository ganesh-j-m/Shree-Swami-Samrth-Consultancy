import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2, RotateCcw, Save, Send } from "lucide-react";
import { api, download } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { Badge, Confirm, Modal } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { ALL_FIELDS, SECTIONS, type FieldDef } from "./formConfig";

const visible = (f: FieldDef, d: any) => !f.showIf || f.showIf(d);

function Input({ f, v, onChange, error, disabled }: { f: FieldDef; v: any; onChange(v: any): void; error?: string; disabled?: boolean }) {
  const id = "f_" + f.key;
  const common = { id, disabled, "aria-invalid": !!error, className: "input" + (error ? " border-red-400" : "") };
  let el;
  if (f.type === "radio") el = <div className="flex flex-wrap gap-2" role="radiogroup">{f.options!.map(([val, lab]) => <label key={val} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${v === val ? "border-brand bg-brand-soft font-semibold" : "border-slate-200"} ${disabled ? "opacity-60" : ""}`}><input type="radio" name={f.key} value={val} checked={v === val} disabled={disabled} onChange={() => onChange(val)} />{lab}</label>)}</div>;
  else if (f.type === "select") el = <select {...common} value={v ?? ""} onChange={(e) => onChange(e.target.value)}><option value="">Select…</option>{f.options!.map(([val, lab]) => <option key={val} value={val}>{lab}</option>)}</select>;
  else if (f.type === "textarea") el = <textarea {...common} rows={3} value={v ?? ""} onChange={(e) => onChange(e.target.value)} />;
  else el = <input {...common} type={f.type === "year" ? "number" : f.type === "tel" ? "tel" : f.type} inputMode={["number", "year", "tel"].includes(f.type) ? "numeric" : undefined} step={f.key.startsWith("percent") ? "0.01" : undefined} maxLength={f.type === "tel" ? 10 : undefined} value={v ?? ""} onChange={(e) => onChange(f.type === "tel" ? e.target.value.replace(/\D/g, "") : f.upper ? e.target.value.toUpperCase() : e.target.value)} />;
  return (
    <div className={f.type === "textarea" || f.key === "instituteName" ? "sm:col-span-2" : ""}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-slate-700">{f.en}{f.req && <span className="text-red-500"> *</span>}</label>
      {f.mr && <p className="mr mb-1 text-sm text-slate-600">{f.mr}</p>}
      {el}
      {f.hint && !error && <p className="mt-1 text-xs text-slate-400">{f.hint}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  );
}

export function FinalForm({ onChanged }: { onChanged(): void | Promise<void> }) {
  const t = useToast();
  const [form, setForm] = useState<any>(null);
  const [data, setData] = useState<any>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [corrOpen, setCorrOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [versions, setVersions] = useState<any[]>([]);
  const dirty = useRef(false);

  const load = async () => {
    const f = await api.get("/student/flow/form");
    setForm(f); setData(f.data ?? {}); setStep(Math.min(f.step ?? 0, SECTIONS.length));
    api.get("/student/flow/form/versions").then(setVersions).catch(() => {});
  };
  useEffect(() => { load().catch(t.err); }, []);
  const locked = !!form?.locked;
  const set = (k: string, v: any) => { dirty.current = true; setData((d: any) => ({ ...d, [k]: v })); setErrors((e) => { const { [k]: _, ...r } = e; return r; }); };

  const save = async (toStep = step, quiet = false) => {
    await api.put("/student/flow/form", { data, step: toStep });
    dirty.current = false;
    if (!quiet) t.ok("Draft saved");
  };
  const validate = async () => {
    const r = await api.post("/student/flow/form/validate");
    const fe: Record<string, string> = r.ok ? {} : r.fieldErrors ?? {};
    setErrors(fe);
    return fe;
  };
  const stepKeys = (i: number) => SECTIONS[i].fields.filter((f) => visible(f, data)).map((f) => f.key);

  async function next() {
    setBusy(true);
    try {
      await save(step, true);
      const fe = await validate();
      const bad = stepKeys(step).filter((k) => fe[k]);
      if (bad.length) { t.err(new Error(`Please correct ${bad.length} field(s) on this page`)); return; }
      await save(step + 1, true); setStep(step + 1); window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) { t.err(e); } finally { setBusy(false); }
  }
  async function toReview() {
    setBusy(true);
    try { await save(SECTIONS.length, true); const fe = await validate(); setStep(SECTIONS.length); if (Object.keys(fe).length) t.err(new Error("Some fields need correction – see the list below")); } catch (e) { t.err(e); } finally { setBusy(false); }
  }
  async function submit() {
    setBusy(true);
    try {
      await save(step, true);
      const r = await api.post("/student/flow/form/submit");
      t.ok(`Information submitted. Application reference ${r.applicationRef}`);
      await load(); await onChanged();
    } catch (e: any) { if (e?.details?.fieldErrors) setErrors(e.details.fieldErrors); t.err(e); } finally { setBusy(false); }
  }
  async function reset() {
    try { await api.post("/student/flow/form/reset"); setResetOpen(false); setErrors({}); await load(); setStep(0); t.ok("Form cleared"); } catch (e) { t.err(e); }
  }
  async function askCorrection() {
    try { await api.post("/student/flow/form/request-correction", { reason }); setCorrOpen(false); setReason(""); t.ok("Correction request sent to the Admin"); } catch (e) { t.err(e); }
  }

  if (!form) return <div className="skeleton h-40" />;
  const filled = ALL_FIELDS.filter((f) => visible(f, data)).filter((f) => data[f.key] !== undefined && data[f.key] !== "").length;
  const total = ALL_FIELDS.filter((f) => visible(f, data)).length;

  // ── Submitted (locked) view ──
  if (locked) return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 p-4">
        <div className="min-w-0 flex-1"><p className="font-semibold text-emerald-900">Information submitted · Application reference <span className="font-mono">{form.applicationRef}</span></p><p className="text-xs text-emerald-800">Version {form.version} · {dateTime(form.submittedAt)} · locked to prevent accidental changes</p></div>
        <button className="btn-primary" onClick={() => download("/student/flow/form.pdf?download=1", "application-information.pdf").catch(t.err)}><Download size={16} />Download PDF</button>
      </div>
      {form.remarks && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Admin remarks:</b> {form.remarks}</p>}
      {SECTIONS.map((s) => (
        <div key={s.title} className="rounded-xl border border-slate-100 p-4">
          <h4 className="mb-2 font-bold">{s.title} <span className="mr text-sm font-normal text-slate-500">· {s.mr}</span></h4>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{s.fields.filter((f) => visible(f, data)).map((f) => <div key={f.key} className="flex justify-between gap-3 border-b border-slate-50 py-1"><dt className="text-slate-500">{f.en}</dt><dd className="text-right font-medium">{String(f.options?.find(([v]) => v === data[f.key])?.[1] ?? data[f.key] ?? "—")}</dd></div>)}</dl>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3"><button className="btn-secondary" onClick={() => setCorrOpen(true)}>Request a correction</button>
        {versions.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-semibold text-brand">Version history ({versions.length})</summary><ul className="mt-2 space-y-1">{versions.map((v) => <li key={v.version}>v{v.version} · {dateTime(v.createdAt)} {v.note && `· ${v.note}`}</li>)}</ul></details>}</div>
      <Modal open={corrOpen} onClose={() => setCorrOpen(false)} title="Request a correction">
        <p className="mb-2 text-sm text-slate-500">Tell the Admin what must be corrected. The form is unlocked only after the Admin approves.</p>
        <textarea className="input" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What is wrong and what should it be?" />
        <div className="mt-3 flex justify-end gap-2"><button className="btn-secondary" onClick={() => setCorrOpen(false)}>Cancel</button><button className="btn-primary" disabled={reason.trim().length < 10} onClick={askCorrection}>Send request</button></div>
      </Modal>
    </div>
  );

  const review = step === SECTIONS.length;
  return (
    <div className="space-y-4">
      {form.status === "CORRECTION_REQUIRED" && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Correction required:</b> {form.remarks ?? "Please update the information and submit again."}</p>}
      <div><div className="mb-1 flex justify-between text-xs text-slate-500"><span>{filled} of {total} answered</span><span>Draft is saved when you press Next or Save</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.round((filled / Math.max(total, 1)) * 100)}%` }} /></div></div>
      <ol className="flex gap-1 overflow-x-auto pb-1">{[...SECTIONS.map((s) => s.title), "Final review"].map((n, i) => <li key={n}><button className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${i === step ? "bg-brand text-white" : i < step ? "bg-brand-soft text-brand" : "bg-slate-100 text-slate-500"}`} onClick={() => i <= step && setStep(i)}>{i + 1}. {n}</button></li>)}</ol>

      {!review ? (
        <div>
          <h3 className="font-bold">{SECTIONS[step].title}</h3><p className="mr mb-3 text-sm text-slate-500">{SECTIONS[step].mr}</p>
          <div className="grid gap-4 sm:grid-cols-2">{SECTIONS[step].fields.filter((f) => visible(f, data)).map((f) => <Input key={f.key} f={f} v={data[f.key]} onChange={(v) => set(f.key, v)} error={errors[f.key]} />)}</div>
        </div>
      ) : (
        <div className="space-y-4">
          <h3 className="font-bold">Final review</h3>
          {Object.keys(errors).length > 0 && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800"><b>Fix these before submitting:</b><ul className="mt-1 list-disc pl-5">{Object.entries(errors).map(([k, m]) => { const si = SECTIONS.findIndex((s) => s.fields.some((f) => f.key === k)); return <li key={k}><button className="underline" onClick={() => setStep(si)}>{ALL_FIELDS.find((f) => f.key === k)?.en ?? k}</button>: {m}</li>; })}</ul></div>}
          {SECTIONS.map((s, si) => <div key={s.title} className="rounded-xl border border-slate-100 p-4"><div className="mb-2 flex justify-between"><h4 className="font-bold">{s.title}</h4><button className="text-sm font-semibold text-brand" onClick={() => setStep(si)}>Edit</button></div>
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{s.fields.filter((f) => visible(f, data)).map((f) => <div key={f.key} className="flex justify-between gap-3 border-b border-slate-50 py-1"><dt className="text-slate-500">{f.en}</dt><dd className="text-right font-medium">{String(f.options?.find(([v]) => v === data[f.key])?.[1] ?? (f.key === "bankAccountNumber" && data[f.key] ? "••••" + String(data[f.key]).slice(-4) : data[f.key]) ?? "—") || "—"}</dd></div>)}</dl></div>)}
          <p className="text-xs text-slate-500">After you submit, the form is locked. Changes later need a correction request that the Admin approves; every version is kept.</p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <div className="flex gap-2"><button className="btn-secondary" disabled={step === 0 || busy} onClick={() => setStep(step - 1)}><ChevronLeft size={16} />Previous</button>
          <button className="btn-ghost" disabled={busy} onClick={() => save().catch(t.err)}><Save size={16} />Save draft</button>
          <button className="btn-ghost text-red-600" disabled={busy || form.status !== "DRAFT"} onClick={() => setResetOpen(true)}><RotateCcw size={16} />Reset</button></div>
        <div className="flex gap-2">
          {!review && step < SECTIONS.length - 1 && <button className="btn-primary" disabled={busy} onClick={next}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Next<ChevronRight size={16} /></button>}
          {!review && step === SECTIONS.length - 1 && <button className="btn-primary" disabled={busy} onClick={toReview}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Final review<ChevronRight size={16} /></button>}
          {review && <button className="btn-primary" disabled={busy || Object.keys(errors).length > 0} onClick={submit}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send size={16} />}Submit information</button>}
        </div>
      </div>
      <p className="text-xs text-slate-400">“Continue later”: just leave this page – your saved draft is here when you return.</p>
      <Confirm open={resetOpen} onClose={() => setResetOpen(false)} onConfirm={reset} danger title="Reset the whole form?" text="All answers you have typed in this form will be cleared. This cannot be undone." />
    </div>
  );
}
