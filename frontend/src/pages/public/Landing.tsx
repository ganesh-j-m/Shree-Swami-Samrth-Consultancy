import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Award, BadgeCheck, BellRing, Building2, ChevronDown, ClipboardCheck, FileText, GraduationCap, Landmark, Mail, MapPin, Phone, Search, Trophy, Users, Sparkles, HeartHandshake, BarChart3, Quote, Megaphone, X, Star } from "lucide-react";
import { useFetch, useTitle } from "@/lib/hooks";
import { api } from "@/lib/api";
import { DemoTag, Skeleton } from "@/components/ui";
import { useToast } from "@/lib/toast";
import { Emblem } from "@/components/Logo";
import { CountUp, Reveal, ScrollProgress } from "@/components/motion";

const ICONS: Record<string, any> = { search: Search, file: FileText, chart: BarChart3, badge: BadgeCheck, users: Users, award: Award, bell: BellRing, school: GraduationCap, trophy: Trophy, star: Star };
const on = (web: any, k: string) => web?.sections?.[k] !== false; // sections default to visible

const Section = ({ id, title, sub, children, tint }: { id?: string; title: string; sub?: string; children: React.ReactNode; tint?: boolean }) => (
  <section id={id} className={`scroll-mt-20 py-14 sm:py-20 ${tint ? "bg-white" : ""}`}>
    <div className="mx-auto max-w-7xl px-4">
      <Reveal className="mx-auto mb-10 max-w-2xl text-center">
        <h2 className="text-2xl font-bold text-navy sm:text-3xl">{title}</h2>
        <div className="mx-auto mt-3 h-1 w-14 rounded-full bg-gradient-to-r from-saffron to-brown" />
        {sub && <p className="mt-3 text-slate-500">{sub}</p>}
      </Reveal>
      {children}
    </div>
  </section>
);

export default function Landing() {
  const { data: s } = useFetch<any>("/public/settings");
  const web = s?.website;
  useTitle(web?.seoTitle || "Shri Swami Samarth Education Consultancy");
  const { data: st, loading: stLoading } = useFetch<any>("/public/stats");
  const { data: stories } = useFetch<any[]>("/public/success-stories");
  const { data: tms } = useFetch<any[]>("/public/testimonials");
  const [banner, setBanner] = useState(true);
  const stats = [
    ["Registered students", st?.registeredStudents, <Users key="a" />],
    ["Colleges covered", st?.collegesCovered, <Building2 key="b" />],
    ["Scholarship opportunities", st?.scholarshipOpportunities, <GraduationCap key="c" />],
    ["Students awarded", st?.studentsAwarded, <Trophy key="d" />],
    ["Success stories", st?.successStories, <Award key="e" />],
  ] as const;
  const cats: string[] = web?.categories ?? [];

  return (
    <>
      <ScrollProgress />
      <AnimatePresence>
        {web?.announcement?.enabled && web.announcement.text && banner && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden bg-gradient-to-r from-brown via-saffron to-brown bg-[length:200%_100%] text-white animate-shimmer">
            <div className="mx-auto flex max-w-7xl items-center justify-center gap-2 px-10 py-2 text-center text-sm font-medium">
              <Megaphone size={16} className="shrink-0" />
              {web.announcement.link ? <a href={web.announcement.link} className="underline-offset-2 hover:underline">{web.announcement.text}</a> : web.announcement.text}
              <button onClick={() => setBanner(false)} aria-label="Dismiss" className="absolute right-3 rounded p-1 hover:bg-white/20"><X size={16} /></button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-navy via-navy-700 to-navy-900 text-white">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 animate-float-slow rounded-full bg-saffron/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 h-96 w-96 animate-float rounded-full bg-brown/30 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 opacity-[.07]" style={{ backgroundImage: "radial-gradient(#fff 1px, transparent 1px)", backgroundSize: "26px 26px" }} />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:py-24 lg:grid-cols-2">
          <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6 }}>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/20"><Sparkles size={14} className="text-saffron" />Private scholarship consultancy</span>
            <h1 className="mt-5 text-3xl font-extrabold leading-tight sm:text-4xl md:text-5xl">{web?.heroTitle ?? "Find, apply for and track scholarships — in one place"}</h1>
            <p className="mt-4 max-w-xl text-base text-slate-200 sm:text-lg">{web?.heroSubtitle}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register" className="btn bg-saffron px-6 py-3 text-white shadow-lg shadow-saffron/30 hover:-translate-y-0.5 hover:bg-orange-500">{web?.heroPrimaryCta || "Register now"} <ArrowRight size={16} /></Link>
              <Link to="/scholarships" className="btn border border-white/30 px-6 py-3 text-white hover:bg-white/10"><Search size={16} />{web?.heroSecondaryCta || "Browse scholarships"}</Link>
            </div>
            <p className="mt-6 text-xs text-slate-300">We guide and track applications. We do not guarantee that any scholarship will be awarded.</p>
          </motion.div>
          <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, delay: 0.1 }} className="relative mx-auto hidden w-full max-w-md lg:block">
            <div className="card relative rotate-2 bg-white/95 p-6 text-slate-800">
              <div className="flex items-center gap-3"><Emblem className="h-14 w-14" /><div><p className="font-bold text-navy">Registration certificate</p><p className="text-xs text-slate-500">Verifiable online with QR</p></div></div>
              <div className="mt-5 space-y-2 text-sm">{(web?.steps?.length ? web.steps.map((x: any) => x.title) : ["Register", "Upload documents", "Get certificate", "Track applications"]).map((x: string, i: number) => <motion.div key={x} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.4 + i * 0.12 }} className="flex items-center gap-2"><BadgeCheck className="text-emerald-500" size={18} /><span>{i + 1}. {x}</span></motion.div>)}</div>
            </div>
            <div className="card absolute -bottom-6 -left-6 flex animate-float items-center gap-2 px-4 py-3 text-slate-800"><BellRing className="text-saffron" /><span className="text-sm font-semibold">Instant status alerts</span></div>
          </motion.div>
        </div>
      </section>

      {/* Live stats (counts only — no money figures on the public site) */}
      {on(web, "stats") && (
        <section className="relative z-10 -mt-8 px-4">
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-card md:grid-cols-5">
            {stats.map(([label, v, icon], i) => (
              <Reveal key={label} delay={i * 0.06} y={12} className={`rounded-xl p-3 text-center ${i === 4 ? "col-span-2 md:col-span-1" : ""}`}>
                <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-orange-50 text-saffron">{icon}</div>
                {stLoading ? <Skeleton className="mx-auto h-7 w-16" /> : <CountUp to={Number(v ?? 0)} className="text-2xl font-extrabold text-navy" />}
                <p className="text-xs text-slate-500">{label}</p>
              </Reveal>
            ))}
          </div>
          {st?.includesDemoData && <p className="mt-2 text-center text-xs text-slate-400">Includes DEMO data in this installation.</p>}
        </section>
      )}

      {/* Category marquee */}
      {on(web, "categories") && cats.length > 0 && (
        <div className="mt-10 overflow-hidden border-y border-slate-100 bg-white py-3" aria-label="Scholarship categories">
          <div className="flex w-max animate-marquee gap-3 hover:[animation-play-state:paused]">
            {[...cats, ...cats].map((c, i) => <Link to="/scholarships" key={i} className="whitespace-nowrap rounded-full bg-orange-50 px-4 py-1.5 text-sm font-semibold text-brown ring-1 ring-orange-100 transition hover:bg-saffron hover:text-white">{c}</Link>)}
          </div>
        </div>
      )}

      {on(web, "about") && (
        <Section id="about" title="About the consultancy" sub={web?.mission}>
          <div className="grid gap-6 md:grid-cols-3">
            {[[HeartHandshake, "Our mission", web?.mission], [Landmark, "Our vision", web?.vision], [ClipboardCheck, "Transparent process", "Every step — registration, certificate, application and result — is visible in your dashboard."]].map(([Icon, t, d]: any, i) => (
              <Reveal key={t} delay={i * 0.1}><div className="card-hover h-full p-6"><span className="inline-flex rounded-xl bg-orange-50 p-3 text-saffron"><Icon /></span><h3 className="mt-3 font-bold">{t}</h3><p className="mt-1 text-sm text-slate-600">{d}</p></div></Reveal>
            ))}
          </div>
        </Section>
      )}

      {on(web, "founder") && web?.founderMessage && (
        <section id="founder" className="scroll-mt-20 bg-gradient-to-br from-orange-50 via-white to-blue-50 py-14 sm:py-20">
          <div className="mx-auto grid max-w-5xl items-center gap-10 px-4 md:grid-cols-[280px_1fr]">
            <Reveal y={30}>
              <div className="relative mx-auto w-56 sm:w-64">
                <div className="absolute -inset-3 rotate-3 rounded-3xl bg-gradient-to-br from-saffron to-brown opacity-90" />
                <FounderPhoto name={web.founderName} />
              </div>
            </Reveal>
            <Reveal delay={0.1} y={30}>
              <Quote className="h-10 w-10 text-saffron/60" />
              <h2 className="mt-2 text-2xl font-bold text-navy sm:text-3xl">A message from our founder</h2>
              <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-slate-700 sm:text-lg">{web.founderMessage}</p>
              <div className="mt-6 border-l-4 border-saffron pl-4"><p className="font-bold text-navy">{web.founderName}</p><p className="text-sm text-brown">{web.founderTitle}</p></div>
            </Reveal>
          </div>
        </section>
      )}

      {on(web, "services") && web?.services?.length > 0 && (
        <Section id="services" tint title="Our services">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {web.services.map((x: any, i: number) => { const Icon = ICONS[x.icon] ?? Award; return (
              <Reveal key={x.title} delay={i * 0.07}><div className="card-hover h-full p-5"><span className="inline-flex rounded-xl bg-gradient-to-br from-orange-50 to-orange-100 p-3 text-saffron"><Icon size={22} /></span><h3 className="mt-3 font-bold text-navy">{x.title}</h3><p className="mt-1 text-sm text-slate-600">{x.desc}</p></div></Reveal>
            ); })}
          </div>
        </Section>
      )}

      {on(web, "how") && web?.steps?.length > 0 && (
        <Section id="how" title="How it works" sub={`${web.steps.length} simple steps from sign-up to scholarship results`}>
          <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {web.steps.map((x: any, i: number) => (
              <Reveal key={x.title} delay={i * 0.1}><li className="card-hover relative h-full p-5 pt-8"><span className="absolute -top-4 left-5 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-navy to-navy-700 font-bold text-white shadow-lg">{i + 1}</span><p className="font-bold text-navy">{x.title}</p><p className="mt-1 text-sm text-slate-600">{x.desc}</p></li></Reveal>
            ))}
          </ol>
        </Section>
      )}

      {on(web, "notices") && web?.notices?.length > 0 && (
        <Section id="notices" tint title="Notices & updates">
          <div className="mx-auto max-w-3xl space-y-3">
            {web.notices.map((n: any, i: number) => (
              <Reveal key={i} delay={i * 0.05}><div className="card-hover flex gap-3 p-4"><span className="mt-0.5 rounded-lg bg-orange-50 p-2 text-saffron"><Megaphone size={18} /></span><div><p className="font-semibold text-navy">{n.link ? <a href={n.link} className="hover:text-saffron">{n.title}</a> : n.title}</p>{n.date && <p className="text-xs text-slate-400">{n.date}</p>}<p className="mt-1 text-sm text-slate-600">{n.text}</p></div></div></Reveal>
            ))}
          </div>
        </Section>
      )}

      {on(web, "stories") && (
        <Section id="stories" title="Success stories" sub="Shared only with the student's consent and verified by our team">
          {!stories?.length ? <p className="text-center text-sm text-slate-400">No verified stories yet.</p> : (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {stories.map((x, i) => (
                <Reveal key={x.id} delay={(i % 3) * 0.08}><article className="card-hover h-full p-5">
                  <div className="flex items-center gap-3">
                    {x.hasPhoto ? <img src={`/api/public/story-photo/${x.id}`} alt={x.name} loading="lazy" className="h-14 w-14 rounded-full object-cover" /> : <span className="flex h-14 w-14 items-center justify-center rounded-full bg-navy font-bold text-white">{x.name?.[0]}</span>}
                    <div><p className="font-bold">{x.name}<DemoTag show={x.isDemo} /></p><p className="text-xs text-slate-500">{x.college}</p></div>
                  </div>
                  <p className="mt-3 text-sm font-semibold text-brown">{x.scholarship}</p>
                  <p className="mt-2 text-sm text-slate-600">{x.story}</p>
                </article></Reveal>
              ))}
            </div>
          )}
        </Section>
      )}

      {on(web, "stories") && tms && tms.length > 0 && (
        <Section id="testimonials" tint title="What students say">
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {tms.map((x, i) => <Reveal key={x.id} delay={(i % 3) * 0.08}><blockquote className="card-hover h-full p-5 text-sm text-slate-600"><p>“{x.content}”</p><footer className="mt-3 font-semibold text-slate-800">{x.name}<DemoTag show={x.isDemo} /><span className="block text-xs font-normal text-slate-500">{x.role}</span></footer></blockquote></Reveal>)}
          </div>
        </Section>
      )}

      {on(web, "faq") && (
        <Section id="faq" title="Frequently asked questions">
          <div className="mx-auto max-w-3xl space-y-2">{web?.faq?.map((f: any) => <Faq key={f.q} {...f} />)}</div>
        </Section>
      )}

      {on(web, "contact") && <Contact s={s} />}
    </>
  );
}

function FounderPhoto({ name }: { name?: string }) {
  const [ok, setOk] = useState(true);
  if (ok) return <img src="/api/public/founder-photo" alt={name ?? "Founder"} onError={() => setOk(false)} className="relative aspect-[4/5] w-full rounded-2xl bg-white object-cover shadow-xl" />;
  return <div className="relative flex aspect-[4/5] w-full items-center justify-center rounded-2xl bg-gradient-to-br from-navy to-navy-700 shadow-xl"><Emblem className="h-24 w-24" /></div>;
}

function Faq({ q, a }: { q: string; a: string }) {
  const [o, setO] = useState(false);
  return (
    <div className="card overflow-hidden">
      <button className="flex w-full items-center justify-between px-5 py-4 text-left font-semibold transition hover:bg-slate-50" aria-expanded={o} onClick={() => setO(!o)}>{q}<ChevronDown className={`shrink-0 transition ${o ? "rotate-180" : ""}`} size={18} /></button>
      <AnimatePresence initial={false}>{o && <motion.p initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden px-5 text-sm text-slate-600"><span className="block pb-4">{a}</span></motion.p>}</AnimatePresence>
    </div>
  );
}

function Contact({ s }: { s: any }) {
  const t = useToast();
  const [f, setF] = useState({ name: "", email: "", mobile: "", message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const c = s?.consultancy ?? {};
  return (
    <section id="contact" className="scroll-mt-20 bg-white py-14 sm:py-20">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 md:grid-cols-2">
        <Reveal><h2 className="text-2xl font-bold text-navy sm:text-3xl">Contact us</h2><div className="mt-3 h-1 w-14 rounded-full bg-gradient-to-r from-saffron to-brown" /><p className="mt-3 text-slate-500">Questions before you register? Send us a message.</p>
          <ul className="mt-6 space-y-3 text-sm">
            {c.address && <li className="flex gap-2"><MapPin size={18} className="shrink-0 text-saffron" />{c.address}</li>}
            {c.phone && <li className="flex gap-2"><Phone size={18} className="shrink-0 text-saffron" />{c.phone}</li>}
            {c.email && <li className="flex gap-2"><Mail size={18} className="shrink-0 text-saffron" />{c.email}</li>}
            {!c.address && !c.phone && !c.email && <li className="text-slate-400">Contact details are set by the Super Admin in Settings.</li>}
          </ul>
        </Reveal>
        <Reveal delay={0.1}><form className="card space-y-3 p-5" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true);
          try { await api.post("/public/contact", f); t.ok("Thank you! We will get back to you soon."); setF({ name: "", email: "", mobile: "", message: "", website: "" }); } catch (er) { t.err(er); } finally { setBusy(false); }
        }}>
          <input className="input" placeholder="Your name" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <div className="grid gap-3 sm:grid-cols-2"><input className="input" type="email" placeholder="Email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /><input className="input" placeholder="Mobile (optional)" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></div>
          <textarea className="input" rows={4} placeholder="How can we help?" required minLength={10} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
          <input className="hidden" tabIndex={-1} autoComplete="off" aria-hidden value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
          <button className="btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Send message"}</button>
        </form></Reveal>
      </div>
    </section>
  );
}
