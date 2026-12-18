import { useState } from "react";
import { Link } from "react-router-dom";
import { Download, Eye, FileText, Lock, Send } from "lucide-react";
import { api, download } from "@/lib/api";
import { PreviewModal } from "@/lib/blob";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date, dateTime } from "@/lib/format";
import { Badge, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { FinalForm } from "./application/FinalForm";
import { Documents } from "./application/Documents";

const STAGES = ["Registration Confirmed", "Information Pending", "Documents Pending", "Application Submitted", "Under Review", "Documents Verified", "Application Approved"];

function Section({ n, title, mr, children, disabled }: { n: number; title: string; mr?: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <section className={`card p-5 ${disabled ? "opacity-60" : ""}`} aria-labelledby={`s${n}`}>
      <h2 id={`s${n}`} className="mb-4 flex flex-wrap items-center gap-2 text-lg font-extrabold uppercase tracking-wide text-slate-800"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand text-sm text-white">{n}</span>{title}{mr && <span className="mr text-sm font-normal normal-case text-slate-500">{mr}</span>}{disabled && <Lock size={16} className="text-slate-400" />}</h2>
      {children}
    </section>
  );
}

export default function Application() {
  useTitle("My application");
  const t = useToast();
  const { data: o, error, loading, reload } = useFetch<any>("/student/flow/overview");
  const { data: docs } = useFetch<any[]>(o?.registered ? "/student/flow/instructions" : null);
  const [preview, setPreview] = useState<{ path: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorBox message={error} retry={reload} />;
  if (loading || !o) return <><PageHeader title="My application" /><Skeleton className="h-40" /></>;

  if (!o.registered) return (
    <>
      <PageHeader title="My application" subtitle="Available after your registration payment is verified." />
      <div className="card p-8 text-center"><Lock className="mx-auto text-slate-400" />
        <p className="mt-3 font-semibold">{o.payment?.status === "PENDING_VERIFICATION" ? "Your payment proof is waiting for Admin verification." : o.payment?.status === "REJECTED" ? "Your payment proof was rejected. Please upload a corrected proof." : "Complete your registration and pay the fee to unlock this page."}</p>
        {o.payment?.referenceId && <p className="mt-1 font-mono text-sm text-slate-500">{o.payment.referenceId}</p>}
        <Link to="/student/registration" className="btn-primary mt-4">Go to registration</Link></div>
    </>
  );

  const stageIdx = STAGES.indexOf(o.stage);
  async function finalSubmit() {
    setBusy(true);
    try { const r = await api.post("/student/flow/submit"); t.ok(`Application submitted: ${r.applicationRef}`); await reload(); } catch (e: any) { t.err(new Error(e?.details?.missing ? `${e.message}: ${e.details.missing.join(", ")}` : e.message)); } finally { setBusy(false); }
  }
  const infoDone = !["DRAFT", "CORRECTION_REQUIRED"].includes(o.form.status);
  return (
    <>
      <PageHeader title="My application" subtitle={`${o.fullName} · Registration ID ${o.registrationId} · ${o.college ?? ""}`} />
      <div className="space-y-6">
        <Section n={1} title="Registration confirmation">
          <div className="flex flex-wrap items-center gap-3"><p className="min-w-[200px] flex-1 text-sm text-slate-600">Your branded registration confirmation. It confirms registration with the consultancy only – it is not a government document and does not guarantee a scholarship.</p>
            <button className="btn-secondary" onClick={() => setPreview({ path: "/student/flow/confirmation.pdf", title: "Registration Confirmation.pdf" })}><Eye size={16} />Preview</button>
            <button className="btn-primary" onClick={() => download("/student/flow/confirmation.pdf?download=1", "registration-confirmation.pdf").catch(t.err)}><Download size={16} />Download PDF</button></div>
        </Section>

        <Section n={2} title="Important documents & instructions" mr="महत्त्वाची कागदपत्रे व सूचना">
          {!docs ? <Skeleton className="h-16" /> : docs.length === 0 ? <p className="text-sm text-slate-500">No documents published yet. They appear here as soon as the Admin publishes them.</p> : (
            <ul className="divide-y">{docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-3"><FileText className="text-brand" />
                <div className="min-w-[200px] flex-1"><p className="font-semibold">{d.title}</p>{d.description && <p className="mr text-sm text-slate-500">{d.description}</p>}<p className="text-xs text-slate-400">{d.mimeType === "application/pdf" ? "PDF" : "Image"} · {Math.round(d.sizeBytes / 1024)} KB · published {date(d.publishedAt ?? d.createdAt)}{d.version > 1 ? ` · v${d.version}` : ""}</p></div>
                <button className="btn-secondary px-3 py-1.5" onClick={() => setPreview({ path: `/student/flow/instructions/${d.id}/file`, title: d.title })}><Eye size={14} />Preview</button>
                <button className="btn-secondary px-3 py-1.5" onClick={() => download(`/student/flow/instructions/${d.id}/file?download=1`, d.title + ".pdf").catch(t.err)}><Download size={14} />Download</button></li>))}</ul>)}
        </Section>

        <Section n={3} title="Final information form" mr="अंतिम माहिती फॉर्म"><FinalForm onChanged={reload} /></Section>
        <Section n={4} title="List of required documents" mr="आवश्यक कागदपत्रांची यादी"><Documents onChanged={reload} /></Section>

        <Section n={5} title="Application submission status">
          <div className="flex flex-wrap items-center gap-3"><Badge status={o.stage === "Application Approved" ? "APPROVED" : o.stage === "Application Rejected" ? "REJECTED" : o.stage === "Correction Required" ? "PENDING" : "UNDER_REVIEW"} label={o.stage} />
            {o.form.applicationRef && <span className="font-mono text-sm">{o.form.applicationRef}</span>}{o.finalSubmittedAt && <span className="text-sm text-slate-500">Submitted {dateTime(o.finalSubmittedAt)}</span>}</div>
          <ol className="my-4 grid gap-2 sm:grid-cols-7">{STAGES.map((s, i) => <li key={s} className={`rounded-lg px-2 py-2 text-center text-xs font-semibold ${i <= stageIdx ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-400"}`}>{s}</li>)}</ol>
          {o.stage === "Application Rejected" && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">Your application was rejected. {o.form.remarks}</p>}
          {o.form.remarks && o.stage === "Correction Required" && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{o.form.remarks}</p>}
          {!o.finalSubmittedAt && (
            <div className="space-y-2"><ul className="text-sm"><li>{infoDone ? "✅" : "⬜"} Final information form submitted</li><li>{o.documents?.complete ? "✅" : "⬜"} All mandatory documents uploaded ({o.documents?.uploaded}/{o.documents?.requiredTotal}){o.documents?.rejected?.length > 0 && " – some need re-upload"}</li></ul>
              <button className="btn-primary" disabled={!o.canFinalSubmit || busy} onClick={finalSubmit}><Send size={16} />Submit final application</button>
              {!o.canFinalSubmit && <p className="text-xs text-slate-500">The button unlocks when the form is submitted and every mandatory document is uploaded.</p>}</div>)}
        </Section>
      </div>
      {preview && <PreviewModal path={preview.path} downloadPath={preview.path} title={preview.title} onClose={() => setPreview(null)} />}
    </>
  );
}
