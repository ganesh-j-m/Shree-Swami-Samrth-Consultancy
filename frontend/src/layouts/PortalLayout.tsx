import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { BarChart3, Bell, Building2, CreditCard, FileBadge2, GraduationCap, HelpCircle, LayoutDashboard, LifeBuoy, LogOut, Menu, Megaphone, ScrollText, Settings, ShieldCheck, Trophy, UserCog, Users, X, FileText, User, ClipboardList, Newspaper, Search } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Brand } from "@/components/Logo";
import { NotificationBell } from "@/components/NotificationBell";
import { api, getCache } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

type Item = { to: string; label: string; icon: React.ReactNode; perm?: string | string[]; superOnly?: boolean; end?: boolean };

const STUDENT_NAV: Item[] = [
  { to: "/student", label: "Overview", icon: <LayoutDashboard size={18} />, end: true },
  { to: "/student/registration", label: "Registration", icon: <ClipboardList size={18} /> },
  { to: "/student/application", label: "My application", icon: <FileText size={18} /> },
  { to: "/student/payments", label: "Payments", icon: <CreditCard size={18} /> },
  { to: "/student/scholarships", label: "Scholarships", icon: <GraduationCap size={18} /> },
  { to: "/student/applications", label: "Scholarship applications", icon: <Trophy size={18} /> },
  { to: "/student/messages", label: "Messages & reminders", icon: <Megaphone size={18} /> },
  { to: "/student/notifications", label: "Notifications", icon: <Bell size={18} /> },
  { to: "/student/support", label: "Support", icon: <LifeBuoy size={18} /> },
  { to: "/student/account", label: "Account", icon: <User size={18} /> },
];

/** Data each page needs first — fetched on hover/touch and once when idle so the click shows content instantly. */
const WARM: Record<string, string[]> = {
  "/admin": ["/admin/overview"], "/admin/students": ["/admin/students?page=1&pageSize=20"], "/admin/payments": ["/admin/payments?page=1&pageSize=20"],
  "/admin/applications": ["/admin/applications?page=1&pageSize=20"], "/admin/scholarships": ["/admin/scholarships?page=1&pageSize=20"], "/admin/colleges": ["/admin/colleges"],
  "/student": ["/student/dashboard"], "/student/scholarships": ["/student/scholarships"], "/student/applications": ["/student/applications"],
  "/college": ["/college/overview", "/college/me"], "/college/students": ["/college/students?page=1&pageSize=20"], "/college/applications": ["/college/applications?page=1&pageSize=20"],
};
const warm = (to: string) => (WARM[to] ?? []).forEach((u) => { if (!getCache.has(u)) api.get(u).catch(() => {}); });

const COLLEGE_NAV: Item[] = [
  { to: "/college", label: "Dashboard", icon: <LayoutDashboard size={18} />, end: true },
  { to: "/college/students", label: "Our students", icon: <Users size={18} /> },
  { to: "/college/records", label: "Student records", icon: <ClipboardList size={18} /> },
  { to: "/college/receipts", label: "Received payments", icon: <CreditCard size={18} /> },
  { to: "/college/reports", label: "Reports", icon: <BarChart3 size={18} /> },
  { to: "/college/applications", label: "Scholarship applications", icon: <Trophy size={18} /> },
  { to: "/college/messages", label: "Messages & reminders", icon: <Megaphone size={18} /> },
  { to: "/college/account", label: "Account", icon: <User size={18} /> },
];

const ADMIN_NAV: Item[] = [
  { to: "/admin", label: "Dashboard", icon: <LayoutDashboard size={18} />, end: true },
  { to: "/admin/students", label: "Students", icon: <Users size={18} />, perm: "students.view" },
  { to: "/admin/scholarships", label: "Scholarships", icon: <GraduationCap size={18} />, perm: ["scholarships.manage", "applications.manage", "results.update", "students.view"] },
  { to: "/admin/applications", label: "Results & status", icon: <Trophy size={18} />, perm: ["applications.manage", "results.update"] },
  { to: "/admin/verifications", label: "Award verification", icon: <ShieldCheck size={18} />, perm: ["awards.verify", "results.update"] },
  { to: "/admin/reg-payments", label: "Registration payments", icon: <CreditCard size={18} />, perm: ["payments.view", "payments.verify"] },
  { to: "/admin/student-documents", label: "All student documents", icon: <FileText size={18} />, perm: ["documents.manage", "documents.verify", "students.view"] },
  { to: "/admin/info-docs", label: "Important documents", icon: <ScrollText size={18} />, perm: "documents.manage" },
  { to: "/admin/finance", label: "Colleges & finance", icon: <Building2 size={18} />, perm: ["finance.audit", "payments.verify", "reports.view"] },
  { to: "/admin/finance/audit", label: "Receipts & audit", icon: <ShieldCheck size={18} />, perm: ["finance.audit", "payments.verify"] },
  { to: "/admin/messages", label: "Messages & reminders", icon: <Megaphone size={18} />, perm: "notifications.send" },
  { to: "/admin/payments", label: "Payments (online)", icon: <CreditCard size={18} />, perm: "payments.view" },
  { to: "/admin/certificates", label: "Certificates", icon: <FileBadge2 size={18} />, perm: "certificates.manage" },
  { to: "/admin/notify", label: "Notifications", icon: <Megaphone size={18} />, perm: "notifications.send" },
  { to: "/admin/colleges", label: "Colleges", icon: <Building2 size={18} />, perm: "colleges.manage" },
  { to: "/admin/reports", label: "Reports", icon: <BarChart3 size={18} />, perm: "reports.view" },
  { to: "/admin/tickets", label: "Support tickets", icon: <HelpCircle size={18} />, perm: "tickets.manage" },
  { to: "/admin/content", label: "Stories & messages", icon: <Newspaper size={18} />, perm: "content.manage" },
  { to: "/admin/activity", label: "Activity log", icon: <ScrollText size={18} />, superOnly: true },
  { to: "/admin/staff", label: "Staff & permissions", icon: <UserCog size={18} />, superOnly: true },
  { to: "/admin/website", label: "Website control", icon: <Newspaper size={18} />, superOnly: true },
  { to: "/admin/settings", label: "Settings", icon: <Settings size={18} />, superOnly: true },
];

function GlobalSearch() {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [res, setRes] = useState<any>(null);
  const nav = useNavigate();
  useEffect(() => {
    if (dq.trim().length < 2) { setRes(null); return; }
    api.get("/admin/search?q=" + encodeURIComponent(dq)).then(setRes).catch(() => setRes(null));
  }, [dq]);
  const go = (to: string) => { setQ(""); setRes(null); nav(to); };
  return (
    <div className="relative hidden w-72 md:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input className="input pl-9" placeholder="Search students, scholarships…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Global search" />
      {res && (
        <div className="card absolute z-40 mt-1 max-h-96 w-full overflow-y-auto p-2 text-sm">
          {res.students?.map((s: any) => <button key={s.id} onClick={() => go(`/admin/students/${s.id}`)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50"><b>{s.profile?.fullName ?? "Student"}</b> <span className="text-slate-400">{s.registrationId}</span></button>)}
          {res.scholarships?.map((s: any) => <button key={s.id} onClick={() => go(`/admin/scholarships`)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50">🎓 {s.name}</button>)}
          {res.colleges?.map((s: any) => <button key={s.id} onClick={() => go(`/admin/colleges`)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50">🏛 {s.name}</button>)}
          {!res.students?.length && !res.scholarships?.length && !res.colleges?.length && <p className="p-3 text-slate-400">No results</p>}
        </div>
      )}
    </div>
  );
}

export default function PortalLayout({ kind }: { kind: "student" | "admin" | "college" }) {
  const loc = useLocation();
  useEffect(() => { const t = setTimeout(() => Object.keys(WARM).filter((k) => k.startsWith(kind === "student" ? "/student" : kind === "college" ? "/college" : "/admin")).forEach(warm), 800); return () => clearTimeout(t); }, [kind]);
  const { user, logout, can } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const theme = kind === "student" ? "student" : kind === "college" ? "college" : user?.role === "SUPER_ADMIN" ? "super" : "admin";
  const items = (kind === "student" ? STUDENT_NAV : kind === "college" ? COLLEGE_NAV : ADMIN_NAV).filter((i) => (i.superOnly ? user?.role === "SUPER_ADMIN" : i.perm ? [i.perm].flat().some(can) : true));

  const TILE = ["bg-orange-400/25 text-orange-200", "bg-sky-400/25 text-sky-200", "bg-emerald-400/25 text-emerald-200", "bg-fuchsia-400/25 text-fuchsia-200", "bg-amber-400/25 text-amber-200", "bg-rose-400/25 text-rose-200", "bg-violet-400/25 text-violet-200", "bg-teal-400/25 text-teal-200"];
  const initials = (user?.fullName ?? user?.loginId ?? "U").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const roleLabel = user?.role === "SUPER_ADMIN" ? "Super Admin" : user?.role === "ADMIN" ? "Staff" : user?.role === "COLLEGE" ? "College" : "Student";
  const sidebar = (
    <nav className="flex h-full flex-col" aria-label="Sidebar">
      <div className="border-b border-white/10 px-4 py-4"><Link to="/" aria-label="Home"><Brand light small /></Link></div>
      <div className="px-5 pt-4 text-[11px] font-bold uppercase tracking-widest text-white/60">{theme === "super" ? "Super admin" : theme === "admin" ? "Staff panel" : theme === "college" ? "College portal" : "Student portal"}</div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {items.map((i, idx) => (
          <li key={i.to}>
            <NavLink to={i.to} end={i.end} onMouseEnter={() => warm(i.to)} onTouchStart={() => warm(i.to)} onClick={() => setOpen(false)}
              className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-medium transition duration-150 active:scale-[.97] ${isActive ? "bg-white text-brand shadow-md" : "text-white/85 hover:translate-x-0.5 hover:bg-white/10"}`}>
              {({ isActive }) => (<><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition ${isActive ? "bg-brand text-white" : TILE[idx % TILE.length]}`}>{i.icon}</span><span className="truncate">{i.label}</span></>)}
            </NavLink>
          </li>
        ))}
      </ul>
      <button onClick={async () => { await logout(); nav("/login"); }} className="m-3 flex items-center gap-3 rounded-xl bg-white/10 px-3 py-2.5 text-sm font-semibold text-white hover:bg-white/20"><LogOut size={18} />Sign out</button>
    </nav>
  );

  return (
    <div data-theme={theme} className="portal-bg min-h-screen lg:flex">
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 sidebar-bg lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal>
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-72 sidebar-bg">{sidebar}</aside>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-30 flex items-center gap-3 border-b border-slate-100 bg-white/90 px-4 py-3 shadow-sm backdrop-blur lg:px-8">
          <button className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu /></button>
          {kind === "admin" && <GlobalSearch />}
          <div className="flex-1" />
          <NotificationBell to={kind === "student" ? "/student/notifications" : kind === "college" ? "/college" : "/admin"} />
          <div className="flex items-center gap-3"><div className="hidden text-right text-sm leading-tight sm:block"><p className="font-semibold text-slate-800">{user?.fullName ?? user?.loginId}</p><p className="text-xs text-slate-500">{user?.loginId}</p></div><span className="hidden rounded-full bg-brand-soft px-2.5 py-1 text-xs font-bold text-brand md:inline">{roleLabel}</span><span className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-brand to-brand-dark text-sm font-bold text-white shadow-md ring-2 ring-white">{initials}</span></div>
        </header>
        <main key={loc.pathname} className="page-in mx-auto max-w-[1500px] p-4 md:p-6 lg:p-8"><Outlet /></main>
      </div>
    </div>
  );
}
