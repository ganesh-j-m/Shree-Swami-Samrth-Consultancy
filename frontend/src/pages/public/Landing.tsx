import { useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, Award, BadgeCheck, BellRing, Building2, ChevronDown, ClipboardCheck, FileText, GraduationCap, HandHelping, Landmark, Mail, MapPin, Phone, Search, Trophy, Users, Wallet, Briefcase, School, Sparkles, HeartHandshake } from "lucide-react";
import { useFetch, useTitle } from "@/lib/hooks";
import { api } from "@/lib/api";
import { inr, num } from "@/lib/format";
import { DemoTag, Skeleton } from "@/components/ui";
import { useToast } from "@/lib/toast";
import { Emblem } from "@/components/Logo";

const fade = { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-60px" }, transition: { duration: 0.5 } };
const Section = ({ id, title, sub, children, tint }: { id?: string; title: string; sub?: string; children: React.ReactNode; tint?: boolean }) => (
  <section id={id} className={`scroll-mt-20 py-16 ${tint ? "bg-white" : ""}`}>
    <div className="mx-auto max-w-7xl px-4">
      <motion.div {...fade} className="mx-auto mb-10 max-w-2xl text-center"><h2 className="text-3xl font-bold text-navy">{title}</h2>{sub && <p className="mt-2 text-slate-500">{sub}</p>}</motion.div>
      {children}
    </div>
  </section>
);

export default function Landing() {
  useTitle("Scholarship guidance, registration & tracking");
  const { data: s } = useFetch<any>("/public/settings");
  const { data: st, loading: stLoading } = useFetch<any>("/public/stats");
  const { data: stories } = useFetch<any[]>("/public/success-stories");
  const { data: tms } = useFetch<any[]>("/public/testimonials");
  const web = s?.website;
  const stats = [
    ["Registered students", st?.registeredStudents, <Users key="a" />, num],
    ["Colleges covered", st?.collegesCovered, <Building2 key="b" />, num],
    ["Scholarship opportunities", st?.scholarshipOpportunities, <GraduationCap key="c" />, num],
    ["Students awarded", st?.studentsAwarded, <Trophy key="d" />, num],
    ["Total amount awarded", st?.totalAmountAwarded, <Wallet key="e" />, inr],
  ] as const;

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-navy via-[#26366e] to-navy-900 text-white">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-saffron/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 h-96 w-96 rounded-full bg-gold/20 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-20 lg:grid-cols-2">
          <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6 }}>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold"><Sparkles size={14} className="text-gold" />Private scholarship consultancy</span>
            <h1 className="mt-5 text-4xl font-extrabold leading-tight md:text-5xl">{web?.heroTitle ?? "Find, apply for and track scholarships — in one place"}</h1>
            <p className="mt-4 max-w-xl text-lg text-slate-200">{web?.heroSubtitle}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register" className="btn bg-saffron text-white hover:bg-orange-600">Register now <ArrowRight size={16} /></Link>
              <Link to="/scholarships" className="btn border border-white/30 text-white hover:bg-white/10"><Search size={16} />Explore scholarships</Link>
            </div>
            <p className="mt-6 text-xs text-slate-300">We guide and track applications. We do not guarantee that any scholarship will be awarded.</p>
          </motion.div>
          <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, delay: 0.1 }} className="relative mx-auto hidden w-full max-w-md lg:block">
            <div className="card relative rotate-2 bg-white/95 p-6 text-slate-800">
              <div className="flex items-center gap-3"><Emblem className="h-12 w-12" /><div><p className="font-bold text-navy">Registration certificate</p><p className="text-xs text-slate-500">Verifiable online with QR</p></div></div>
              <div className="mt-5 space-y-2 text-sm">{["Create account & profile", "Upload documents", "Pay registration fee", "Download certificate", "Track every application"].map((x, i) => <div key={x} className="flex items-center gap-2"><BadgeCheck className="text-emerald-500" size={18} /><span>{i + 1}. {x}</span></div>)}</div>
            </div>
            <motion.div animate={{ y: [0, -8, 0] }} transition={{ repeat: Infinity, duration: 4 }} className="card absolute -bottom-6 -left-6 flex items-center gap-2 px-4 py-3 text-slate-800"><BellRing className="text-saffron" /><span className="text-sm font-semibold">Instant status alerts</span></motion.div>
          </motion.div>
        </div>
      </section>

      {/* Live stats */}
      <section className="-mt-8 relative z-10 px-4">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-card md:grid-cols-5">
          {stats.map(([label, v, icon, fmt]) => (
            <div key={label} className="rounded-xl p-3 text-center">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-orange-50 text-saffron">{icon}</div>
              {stLoading ? <Skeleton className="mx-auto h-7 w-16" /> : <p className="text-2xl font-extrabold text-navy">{fmt(v)}</p>}
              <p className="text-xs text-slate-500">{label}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-center text-xs text-slate-400">Live from our database; only admin-verified awards are counted.{st?.includesDemoData && " Includes DEMO data in this installation."}</p>
      </section>

      <Section id="about" title="About the consultancy" sub={web?.mission}>
        <div className="grid gap-6 md:grid-cols-3">
          {[[HeartHandshake, "Our mission", web?.mission], [Landmark, "Our vision", web?.vision], [ClipboardCheck, "Transparent process", "Every step — fee, certificate, application and result — is visible in your dashboard."]].map(([Icon, t, d]: any) => (
            <motion.div {...fade} key={t} className="card p-6"><Icon className="text-saffron" /><h3 className="mt-3 font-bold">{t}</h3><p className="mt-1 text-sm text-slate-600">{d}</p></motion.div>
          ))}
        </div>
      </Section>

      <Section id="services" tint title="Our services">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[[Search, "Scholarship discovery"], [ClipboardCheck, "Student registration"], [HandHelping, "Application assistance"], [FileText, "Document guidance"], [Award, "Application tracking"], [BellRing, "Status updates"], [Users, "Student support"]].map(([Icon, t]: any) => (
            <motion.div {...fade} whileHover={{ y: -4 }} key={t} className="card flex items-center gap-3 p-4"><span className="rounded-xl bg-orange-50 p-3 text-saffron"><Icon size={20} /></span><span className="font-semibold">{t}</span></motion.div>
          ))}
        </div>
      </Section>

      <Section id="how" title="How it works" sub="Six simple steps from sign-up to scholarship results">
        <ol className="grid gap-4 md:grid-cols-3">
          {["Student registration", "Profile and document submission", "Consultancy registration fee payment", "Official registration certificate", "Scholarship application tracking", "Scholarship result updates"].map((t, i) => (
            <motion.li {...fade} key={t} className="card relative p-5 pl-16"><span className="absolute left-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-navy font-bold text-white">{i + 1}</span><p className="font-semibold">{t}</p></motion.li>
          ))}
        </ol>
      </Section>

      <Section id="categories" tint title="Scholarship categories">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[[Briefcase, "Private scholarships"], [School, "College scholarships"], [Building2, "Corporate scholarships"], [Trophy, "Merit-based scholarships"], [HandHelping, "Need-based scholarships"], [Landmark, "Special institutional scholarships"]].map(([Icon, t]: any) => (
            <Link to="/scholarships" key={t} className="card flex items-center gap-3 p-5 transition hover:-translate-y-1"><Icon className="text-navy" /><span className="font-semibold">{t}</span><ArrowRight className="ml-auto text-slate-300" size={16} /></Link>
          ))}
        </div>
      </Section>

      <Section id="stories" title="Success stories" sub="Shared only with the student's consent and verified by our team">
        {!stories?.length ? <p className="text-center text-sm text-slate-400">No verified stories yet.</p> : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {stories.map((x) => (
              <motion.article {...fade} key={x.id} className="card p-5">
                <div className="flex items-center gap-3">
                  {x.hasPhoto ? <img src={`/api/public/story-photo/${x.id}`} alt={x.name} loading="lazy" className="h-14 w-14 rounded-full object-cover" /> : <span className="flex h-14 w-14 items-center justify-center rounded-full bg-navy font-bold text-white">{x.name?.[0]}</span>}
                  <div><p className="font-bold">{x.name}<DemoTag show={x.isDemo} /></p><p className="text-xs text-slate-500">{x.college}</p></div>
                </div>
                <p className="mt-3 text-sm font-semibold text-saffron">{x.scholarship} · {inr(x.amount)}</p>
                <p className="mt-2 text-sm text-slate-600">{x.story}</p>
              </motion.article>
            ))}
          </div>
        )}
      </Section>

      <Section id="testimonials" tint title="What students say">
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {tms?.map((x) => <motion.blockquote {...fade} key={x.id} className="card p-5 text-sm text-slate-600"><p>“{x.content}”</p><footer className="mt-3 font-semibold text-slate-800">{x.name}<DemoTag show={x.isDemo} /><span className="block text-xs font-normal text-slate-500">{x.role}</span></footer></motion.blockquote>)}
          {tms && !tms.length && <p className="col-span-full text-center text-sm text-slate-400">No testimonials yet.</p>}
        </div>
      </Section>

      <Section id="faq" title="Frequently asked questions">
        <div className="mx-auto max-w-3xl space-y-2">{web?.faq?.map((f: any) => <Faq key={f.q} {...f} />)}</div>
      </Section>

      <Contact s={s} />
    </>
  );
}

function Faq({ q, a }: { q: string; a: string }) {
  const [o, setO] = useState(false);
  return (
    <div className="card overflow-hidden">
      <button className="flex w-full items-center justify-between px-5 py-4 text-left font-semibold" aria-expanded={o} onClick={() => setO(!o)}>{q}<ChevronDown className={`transition ${o ? "rotate-180" : ""}`} size={18} /></button>
      {o && <p className="px-5 pb-4 text-sm text-slate-600">{a}</p>}
    </div>
  );
}

function Contact({ s }: { s: any }) {
  const t = useToast();
  const [f, setF] = useState({ name: "", email: "", mobile: "", message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const c = s?.consultancy ?? {};
  return (
    <section id="contact" className="scroll-mt-20 bg-white py-16">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 md:grid-cols-2">
        <div><h2 className="text-3xl font-bold text-navy">Contact us</h2><p className="mt-2 text-slate-500">Questions before you register? Send us a message.</p>
          <ul className="mt-6 space-y-3 text-sm">
            {c.address && <li className="flex gap-2"><MapPin size={18} className="text-saffron" />{c.address}</li>}
            {c.phone && <li className="flex gap-2"><Phone size={18} className="text-saffron" />{c.phone}</li>}
            {c.email && <li className="flex gap-2"><Mail size={18} className="text-saffron" />{c.email}</li>}
            {!c.address && !c.phone && !c.email && <li className="text-slate-400">Contact details are set by the Super Admin in Settings.</li>}
          </ul>
        </div>
        <form className="card space-y-3 p-5" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true);
          try { await api.post("/public/contact", f); t.ok("Thank you! We will get back to you soon."); setF({ name: "", email: "", mobile: "", message: "", website: "" }); } catch (er) { t.err(er); } finally { setBusy(false); }
        }}>
          <input className="input" placeholder="Your name" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3"><input className="input" type="email" placeholder="Email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /><input className="input" placeholder="Mobile (optional)" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></div>
          <textarea className="input" rows={4} placeholder="How can we help?" required minLength={10} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
          <input className="hidden" tabIndex={-1} autoComplete="off" aria-hidden value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
          <button className="btn-primary w-full" disabled={busy}>Send message</button>
        </form>
      </div>
    </section>
  );
}
