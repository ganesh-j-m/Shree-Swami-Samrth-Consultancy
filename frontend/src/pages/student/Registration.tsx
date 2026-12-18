import { QrPayment } from "@/components/QrPayment";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "framer-motion";
import { Check, FileUp, Loader2, Trash2, ShieldCheck, Eye } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api, download, openFile } from "@/lib/api";
import { useFetch, useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { useAuth } from "@/lib/auth";
import { Badge, Field, Skeleton } from "@/components/ui";
import { inr, title as nice } from "@/lib/format";

const STEPS = ["Personal", "Academic", "Financial", "Documents", "Review & pay"];
const optNum = (min: number, max: number, msg: string) => z.preprocess((v) => (v === "" || v == null || Number.isNaN(v) ? undefined : Number(v)), z.number({ invalid_type_error: msg }).min(min, msg).max(max, msg).optional());
const req = (m: string) => z.string({ required_error: m }).trim().min(1, m);

const personal = z.object({
  fullName: req("Enter your full name").min(2),
  dob: req("Select your date of birth").refine((v) => new Date(v) < new Date(), "Date of birth must be in the past"),
  gender: z.enum(["MALE", "FEMALE", "OTHER"], { errorMap: () => ({ message: "Select gender" }) }),
  mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
  email: z.string().trim().email("Enter a valid email").or(z.literal("")),
  address: req("Enter your address"), district: req("Enter district"), state: req("Enter state"),
  pinCode: z.string().regex(/^\d{6}$/, "PIN code must be 6 digits"),
});
const academic = z.object({
  collegeId: z.preprocess((v) => (v === "" ? undefined : Number(v)), z.number({ required_error: "Select your college", invalid_type_error: "Select your college" })),
  universityName: z.string().trim().optional(),
  courseId: z.preprocess((v) => (v === "" ? undefined : Number(v)), z.number({ required_error: "Select your course", invalid_type_error: "Select your course" })),
  stream: z.string().trim().optional(),
  currentYear: z.preprocess((v) => Number(v), z.number().min(1, "Select year").max(6)),
  semester: optNum(1, 12, "Semester must be 1–12"),
  prn: req("Enter PRN / enrollment number").min(3, "Too short"),
  percentage: z.preprocess((v) => (v === "" ? undefined : Number(v)), z.number({ required_error: "Enter percentage / CGPA", invalid_type_error: "Enter a number" }).min(0).max(100, "Enter percentage (0–100). For CGPA enter the percentage equivalent")),
});
const financial = z.object({
  familyIncome: optNum(0, 1e9, "Enter a valid amount"),
  bankAccountHolder: z.string().trim().optional(),
  bankAccountNumber: z.string().trim().regex(/^\d{9,18}$/, "Account number must be 9–18 digits").or(z.literal("")),
  ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC (e.g. SBIN0001234)").or(z.literal("")),
});
const schemas = [personal, academic, financial];
const all = personal.merge(academic).merge(financial);
type Form = z.infer<typeof all>;

const DOCS: [string, string, boolean][] = [
  ["PHOTO", "Passport-size photograph (JPG/PNG)", true], ["COLLEGE_ID", "College ID card", true], ["BONAFIDE", "Bonafide certificate", false],
  ["MARKSHEET", "Previous marksheet", false], ["INCOME_CERTIFICATE", "Income certificate", false],
  ["AADHAAR", "Aadhaar copy (optional — only if a scholarship you apply for requires it)", false], ["OTHER", "Other scholarship documents", false],
];

export default function Registration() {
  useTitle("Registration");
  const t = useToast();
  const nav = useNavigate();
  const { refresh } = useAuth();
  const { data: dash, reload: reloadDash } = useFetch<any>("/student/dashboard");
  const { data: prof, loading } = useFetch<any>("/student/profile");
  const { data: ref } = useFetch<any>("/public/reference");
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const { register, handleSubmit, reset, getValues, trigger, formState: { errors } } = useForm<any>({ mode: "onTouched" });
  const locked = dash?.student.status === "REGISTERED";

  useEffect(() => {
    if (!prof?.profile) return;
    const p = prof.profile;
    reset({
      fullName: p.fullName ?? "", dob: p.dob?.slice(0, 10) ?? "", gender: p.gender ?? "", mobile: p.mobile ?? "", email: p.email ?? "", address: p.address ?? "", district: p.district ?? "", state: p.state ?? "Maharashtra", pinCode: p.pinCode ?? "",
      collegeId: p.collegeId ?? "", universityName: p.universityName ?? "", courseId: p.courseId ?? "", stream: p.stream ?? "", currentYear: p.currentYear ?? "", semester: p.semester ?? "", prn: p.prn ?? "", percentage: p.percentage ?? "",
      familyIncome: p.familyIncome ?? "", bankAccountHolder: p.bankAccountHolder ?? "", bankAccountNumber: "", ifsc: p.ifsc ?? "",
    });
  }, [prof, reset]);

  async function save(): Promise<boolean> {
    const v = getValues();
    const body: any = { ...v };
    for (const k of Object.keys(body)) if (body[k] === "" || body[k] === undefined || Number.isNaN(body[k])) delete body[k];
    setSaving(true);
    try { await api.put("/student/profile", body); await reloadDash(); return true; } catch (e) { t.err(e); return false; } finally { setSaving(false); }
  }
  async function next() {
    if (step < 3) {
      const res = schemas[step].safeParse(getValues());
      if (!res.success) { await trigger(Object.keys((schemas[step] as any).shape)); t.err(new Error(res.error.issues[0].message)); return; }
    }
    if (step < 3 && !(await save())) return;
    setStep(step + 1);
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-bold">Student registration</h1>
      <p className="mb-5 text-sm text-slate-500">Your progress is saved at every step. You can leave and come back anytime.</p>
      <ol className="mb-6 flex items-center gap-1" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-1">
            <button onClick={() => i <= step && setStep(i)} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i < step ? "bg-brand text-white" : i === step ? "bg-brand text-white ring-4 ring-brand/20" : "bg-slate-200 text-slate-500"}`} aria-current={i === step}>{i < step ? <Check size={14} /> : i + 1}</button>
            <span className={`hidden text-xs font-semibold sm:block ${i === step ? "text-brand" : "text-slate-400"}`}>{s}</span>
            {i < STEPS.length - 1 && <div className={`h-0.5 flex-1 ${i < step ? "bg-brand" : "bg-slate-200"}`} />}
          </li>))}
      </ol>
      {locked && <div className="mb-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">You are registered ({dash.student.registrationId}). Your name, college and PRN are locked — raise a support request to change them.</div>}
      <motion.div key={step} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="card p-6">
        {loading ? <Skeleton className="h-64" /> : (
          <form onSubmit={(e) => e.preventDefault()} className="space-y-4">
            {step === 0 && (<div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field label="Full name (as on college records)" error={errors.fullName?.message as string}><input className="input" disabled={locked} {...register("fullName")} /></Field></div>
              <Field label="Date of birth" error={errors.dob?.message as string}><input type="date" className="input" {...register("dob")} /></Field>
              <Field label="Gender" error={errors.gender?.message as string}><select className="input" {...register("gender")}><option value="">Select…</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></select></Field>
              <Field label="Mobile number" error={errors.mobile?.message as string}><input className="input" inputMode="numeric" maxLength={10} {...register("mobile")} /></Field>
              <Field label="Email" error={errors.email?.message as string}><input className="input" type="email" {...register("email")} /></Field>
              <div className="sm:col-span-2"><Field label="Address" error={errors.address?.message as string}><textarea className="input" rows={2} {...register("address")} /></Field></div>
              <Field label="District" error={errors.district?.message as string}><input className="input" {...register("district")} /></Field>
              <Field label="State" error={errors.state?.message as string}><input className="input" {...register("state")} /></Field>
              <Field label="PIN code" error={errors.pinCode?.message as string}><input className="input" inputMode="numeric" maxLength={6} {...register("pinCode")} /></Field>
            </div>)}
            {step === 1 && (<div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field label="College" error={errors.collegeId?.message as string} hint="Can't find your college? Raise a support request."><select className="input" disabled={locked} {...register("collegeId")}><option value="">Select college…</option>{ref?.colleges.map((c: any) => <option key={c.id} value={c.id}>{c.name}{c.district ? ` — ${c.district}` : ""}</option>)}</select></Field></div>
              <Field label="University" error={errors.universityName?.message as string}><input className="input" {...register("universityName")} /></Field>
              <Field label="Course" error={errors.courseId?.message as string}><select className="input" {...register("courseId")}><option value="">Select course…</option>{ref?.courses.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="Stream / specialisation" error={errors.stream?.message as string}><input className="input" {...register("stream")} /></Field>
              <Field label="Current year" error={errors.currentYear?.message as string}><select className="input" {...register("currentYear")}><option value="">Select…</option>{[1, 2, 3, 4, 5, 6].map((y) => <option key={y} value={y}>Year {y}</option>)}</select></Field>
              <Field label="Semester" error={errors.semester?.message as string}><input className="input" type="number" min={1} max={12} {...register("semester")} /></Field>
              <Field label="Academic year"><input className="input bg-slate-50" disabled value={ref?.academicYears.find((a: any) => a.isCurrent)?.label ?? "—"} /></Field>
              <Field label="PRN / enrollment number" error={errors.prn?.message as string}><input className="input uppercase" disabled={locked} {...register("prn")} /></Field>
              <Field label="Previous percentage / CGPA-equivalent %" error={errors.percentage?.message as string}><input className="input" type="number" step="0.01" {...register("percentage")} /></Field>
            </div>)}
            {step === 2 && (<div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2 flex gap-2 rounded-xl bg-sky-50 p-3 text-xs text-sky-800"><ShieldCheck size={16} className="shrink-0" />Bank details are optional now and are needed only if a scholarship pays you directly. The account number is stored encrypted and only the last 4 digits are ever displayed.</div>
              <Field label="Family annual income (₹)" error={errors.familyIncome?.message as string}><input className="input" type="number" min={0} {...register("familyIncome")} /></Field>
              <Field label="Account holder name" error={errors.bankAccountHolder?.message as string}><input className="input" {...register("bankAccountHolder")} /></Field>
              <Field label="Bank account number" error={errors.bankAccountNumber?.message as string} hint={prof?.profile?.bankAccountMasked ? `Saved: ${prof.profile.bankAccountMasked} (leave empty to keep)` : undefined}><input className="input" inputMode="numeric" autoComplete="off" {...register("bankAccountNumber")} /></Field>
              <Field label="IFSC code" error={errors.ifsc?.message as string}><input className="input uppercase" {...register("ifsc")} /></Field>
            </div>)}
            {step === 3 && <Documents onChange={reloadDash} />}
            {step === 4 && <ReviewPay dash={dash} prof={prof} reload={async () => { await reloadDash(); await refresh(); }} onDone={() => nav("/student")} />}
            {step < 4 && (
              <div className="flex justify-between border-t pt-4">
                <button type="button" className="btn-secondary" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
                <button type="button" className="btn-primary" disabled={saving} onClick={next}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}{step === 3 ? "Continue to review" : "Save & continue"}</button>
              </div>)}
            {step === 4 && <div className="border-t pt-4"><button type="button" className="btn-secondary" onClick={() => setStep(3)}>Back</button></div>}
          </form>)}
      </motion.div>
    </div>
  );
}

function Documents({ onChange }: { onChange(): void }) {
  const t = useToast();
  const { data, reload } = useFetch<any[]>("/student/documents");
  const [busy, setBusy] = useState<string | null>(null);
  const refs = useRef<Record<string, HTMLInputElement | null>>({});
  async function up(type: string, file?: File) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return t.err(new Error("File is larger than 5 MB"));
    setBusy(type);
    const f = new FormData(); f.set("type", type); f.set("file", file);
    try { await api.upload("/student/documents", f); t.ok("Uploaded"); await reload(); onChange(); } catch (e) { t.err(e); } finally { setBusy(null); if (refs.current[type]) refs.current[type]!.value = ""; }
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">JPG, PNG or PDF, up to 5 MB each. Photograph must be an image. Items marked * are required.</p>
      {DOCS.map(([type, label, required]) => {
        const mine = data?.filter((d) => d.type === type) ?? [];
        return (
          <div key={type} className="rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">{label}{required && <span className="text-red-600"> *</span>}</p>
              <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy === type} onClick={() => refs.current[type]?.click()}>{busy === type ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp size={14} />}{mine.length && type !== "OTHER" ? "Replace" : "Upload"}</button>
              <input ref={(el) => { refs.current[type] = el; }} type="file" hidden accept={type === "PHOTO" ? "image/jpeg,image/png" : "image/jpeg,image/png,application/pdf"} onChange={(e) => up(type, e.target.files?.[0])} />
            </div>
            {mine.map((d) => (
              <div key={d.id} className="mt-2 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs">
                <span className="flex-1 truncate">{d.originalName}</span><Badge status={d.verificationStatus} />
                {d.remarks && <span className="text-red-600">{d.remarks}</span>}
                <button type="button" aria-label="View" onClick={() => openFile(`/documents/${d.id}/file`).catch(t.err)}><Eye size={14} /></button>
                {d.verificationStatus !== "VERIFIED" && <button type="button" aria-label="Delete" onClick={() => api.del(`/student/documents/${d.id}`).then(() => { reload(); onChange(); }).catch(t.err)}><Trash2 size={14} className="text-red-500" /></button>}
              </div>))}
          </div>);
      })}
    </div>
  );
}

declare global { interface Window { Razorpay?: any } }
function loadRazorpay() {
  return new Promise<boolean>((resolve) => {
    if (window.Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true); s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

function ReviewPay({ dash, prof, reload, onDone }: { dash: any; prof: any; reload(): Promise<void>; onDone(): void }) {
  const t = useToast();
  const nav = useNavigate();
  const p = prof?.profile;
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [agree, setAgree] = useState(false);
  const qrModeEarly = dash?.registrationMode === "QR";
  const missing = useMemo(() => [...(dash?.completion.missingFields ?? []), ...(qrModeEarly ? [] : (dash?.completion.missingDocuments ?? []).map((d: string) => nice(d)))], [dash]);
  const registered = dash?.student.status === "REGISTERED";
  const mock = dash?.paymentMode === "mock";
  const qrMode = dash?.registrationMode === "QR";

  async function pay(mockOutcome?: "success" | "failure") {
    setBusy(true);
    try {
      await api.post("/student/profile/submit");
      const order = await api.post("/student/payment/order");
      if (order.mode === "mock") {
        const r = await api.post("/student/payment/mock", { orderId: order.orderId, outcome: mockOutcome ?? "success" });
        setResult(r);
        if (r.status === "SUCCESS") t.ok("Payment verified (test mode)"); else t.err(new Error("Payment failed. You can retry."));
        await reload();
      } else {
        if (!(await loadRazorpay())) throw new Error("Could not load the payment window. Check your internet connection.");
        const rz = new window.Razorpay({
          key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency, name: "Registration fee", description: order.description,
          prefill: { name: p?.fullName, email: p?.email, contact: p?.mobile },
          // This callback only *reports* the result; the server verifies the signature before marking anything as paid.
          handler: async (resp: any) => {
            try {
              const r = await api.post("/student/payment/verify", { orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature });
              setResult(r); t.ok("Payment verified"); await reload();
            } catch (e) { t.err(e); }
          },
          modal: { ondismiss: () => { api.post("/student/payment/failure", { orderId: order.orderId, reason: "Checkout closed" }).catch(() => {}); setBusy(false); } },
        });
        rz.on("payment.failed", (r: any) => { api.post("/student/payment/failure", { orderId: order.orderId, reason: r?.error?.description }).catch(() => {}); t.err(new Error(r?.error?.description ?? "Payment failed")); });
        rz.open();
      }
    } catch (e) { t.err(e); } finally { setBusy(false); }
  }

  const rows: [string, any][] = [["Name", p?.fullName], ["Date of birth", p?.dob?.slice(0, 10)], ["Mobile", p?.mobile], ["Email", p?.email], ["College PRN", p?.prn], ["Course / year", `${p?.stream ?? ""} · Year ${p?.currentYear ?? "—"}`], ["Percentage", p?.percentage && `${p.percentage}%`], ["Bank account", p?.bankAccountMasked ?? "Not provided"]];

  if (registered || result?.status === "SUCCESS") return (
    <div className="py-6 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><Check size={32} /></div>
      <h2 className="mt-4 text-xl font-bold">You are registered!</h2>
      <p className="mt-1 text-sm text-slate-500">Registration ID: <b>{dash?.student.registrationId ?? result?.registrationId}</b></p>
      <div className="mt-5 flex justify-center gap-2"><button className="btn-primary" onClick={() => nav("/student/application")}>Open my application</button><button className="btn-secondary" onClick={() => download("/student/certificate/pdf", "certificate.pdf").catch(t.err)}>Download certificate</button><button className="btn-secondary" onClick={onDone}>Go to dashboard</button></div>
    </div>
  );
  if (qrMode) return (
    <div className="space-y-5">
      <h2 className="font-bold">Review your details</h2>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{rows.map(([k, v]) => <div key={k} className="flex justify-between border-b border-slate-100 py-1.5"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{v || "—"}</dd></div>)}</dl>
      <h2 className="font-bold">Pay the registration fee</h2>
      <QrPayment missing={missing} onChanged={reload} />
    </div>
  );
  return (
    <div className="space-y-5">
      <h2 className="font-bold">Review your details</h2>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{rows.map(([k, v]) => <div key={k} className="flex justify-between border-b border-slate-100 py-1.5"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{v || "—"}</dd></div>)}</dl>
      {missing.length > 0 && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">Please complete before paying: {missing.join(", ")}.</div>}
      <div className="rounded-xl bg-brand-soft p-4">
        <p className="text-sm text-slate-600">Consultancy registration / service fee</p>
        <p className="text-3xl font-extrabold text-brand">{inr(dash?.fee?.amount)}</p>
        <p className="mt-1 text-xs text-slate-500">This fee is for the consultancy's registration and guidance service. It is not a scholarship fee and does not guarantee a scholarship. See the refund policy.</p>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />I confirm the details above are correct and I accept the terms.</label>
      {mock && <div className="rounded-xl border border-dashed border-amber-400 bg-amber-50 p-3 text-xs text-amber-800"><b>TEST MODE</b> — no real money is charged. The built-in test gateway is used. Real payments need Razorpay keys (see README).</div>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy || missing.length > 0 || !agree} onClick={() => pay("success")}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{mock ? "Pay (test mode)" : "Pay securely with Razorpay"}</button>
        {mock && <button className="btn-secondary" disabled={busy || missing.length > 0 || !agree} onClick={() => pay("failure")}>Simulate failed payment</button>}
      </div>
      {result?.status === "FAILED" && <p className="text-sm text-red-600">The payment failed. No amount was recorded as paid — you can try again.</p>}
    </div>
  );
}
