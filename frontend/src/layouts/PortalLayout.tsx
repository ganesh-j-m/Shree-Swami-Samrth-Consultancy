
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bell,
  Building2,
  CreditCard,
  FileBadge2,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Megaphone,
  ScrollText,
  Settings,
  ShieldCheck,
  Trophy,
  UserCog,
  Users,
  User,
  ClipboardList,
  Newspaper,
  Search,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "@/lib/auth";
import { Brand } from "@/components/Logo";
import { NotificationBell } from "@/components/NotificationBell";
import { api } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";

type Item = {
  to: string;
  label: string;
  icon: React.ReactNode;
  perm?: string | string[];
  superOnly?: boolean;
  end?: boolean;
};

const STUDENT_NAV: Item[] = [
  { to: "/student", label: "Overview", icon: <LayoutDashboard size={19} />, end: true },
  { to: "/student/registration", label: "Registration", icon: <ClipboardList size={19} /> },
  { to: "/student/payments", label: "Payments", icon: <CreditCard size={19} /> },
  { to: "/student/scholarships", label: "Scholarships", icon: <GraduationCap size={19} /> },
  { to: "/student/applications", label: "My applications", icon: <Trophy size={19} /> },
  { to: "/student/notifications", label: "Notifications", icon: <Bell size={19} /> },
  { to: "/student/support", label: "Support", icon: <LifeBuoy size={19} /> },
  { to: "/student/account", label: "Account", icon: <User size={19} /> },
];

const ADMIN_NAV: Item[] = [
  { to: "/admin", label: "Dashboard", icon: <LayoutDashboard size={19} />, end: true },
  { to: "/admin/students", label: "Students", icon: <Users size={19} />, perm: "students.view" },
  { to: "/admin/scholarships", label: "Scholarships", icon: <GraduationCap size={19} />, perm: ["scholarships.manage", "applications.manage", "results.update", "students.view"] },
  { to: "/admin/applications", label: "Results & status", icon: <Trophy size={19} />, perm: ["applications.manage", "results.update"] },
  { to: "/admin/verifications", label: "Award verification", icon: <ShieldCheck size={19} />, perm: ["awards.verify", "results.update"] },
  { to: "/admin/payments", label: "Payments", icon: <CreditCard size={19} />, perm: "payments.view" },
  { to: "/admin/certificates", label: "Certificates", icon: <FileBadge2 size={19} />, perm: "certificates.manage" },
  { to: "/admin/notify", label: "Notifications", icon: <Megaphone size={19} />, perm: "notifications.send" },
  { to: "/admin/colleges", label: "Colleges", icon: <Building2 size={19} />, perm: "colleges.manage" },
  { to: "/admin/reports", label: "Reports", icon: <BarChart3 size={19} />, perm: "reports.view" },
  { to: "/admin/tickets", label: "Support tickets", icon: <HelpCircle size={19} />, perm: "tickets.manage" },
  { to: "/admin/content", label: "Website content", icon: <Newspaper size={19} />, perm: "content.manage" },
  { to: "/admin/activity", label: "Activity log", icon: <ScrollText size={19} />, superOnly: true },
  { to: "/admin/staff", label: "Staff & permissions", icon: <UserCog size={19} />, superOnly: true },
  { to: "/admin/settings", label: "Settings", icon: <Settings size={19} />, superOnly: true },
];

function GlobalSearch() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const dq = useDebounced(q);
  const nav = useNavigate();

  useEffect(() => {
    let active = true;
    const query = dq.trim();

    if (query.length < 2) {
      setRes(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setRes(null);

    api
      .get("/admin/search?q=" + encodeURIComponent(query))
      .then((data) => {
        if (active) setRes(data);
      })
      .catch(() => {
        if (active) setRes(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [dq]);

  const go = (to: string) => {
    setQ("");
    setRes(null);
    nav(to);
  };

  const hasResults =
    !!res &&
    ((res.students?.length ?? 0) > 0 ||
      (res.scholarships?.length ?? 0) > 0 ||
      (res.colleges?.length ?? 0) > 0);

  return (
    <div className="relative hidden w-72 lg:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-slate-400" />

      <input
        className="input pl-9 pr-9 transition-all duration-200 focus:border-brand focus:ring-2 focus:ring-brand/10"
        placeholder="Search students, scholarships..."
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Global search"
      />

      {q && (
        <button
          onClick={() => {
            setQ("");
            setRes(null);
          }}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
          aria-label="Clear search"
        >
          <X size={15} />
        </button>
      )}

      <AnimatePresence>
        {q.trim().length >= 2 && (
          <motion.div
            initial={{ opacity: 0, y: 7, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 5 }}
            transition={{ duration: 0.15 }}
            className="card absolute z-40 mt-2 max-h-96 w-full overflow-y-auto rounded-xl border border-slate-100 bg-white p-2 shadow-xl"
          >
            {loading && (
              <div className="flex items-center gap-2 p-4 text-sm text-slate-500">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
                Searching...
              </div>
            )}

            {!loading && hasResults && (
              <div className="space-y-1">
                {res.students?.map((s: any) => (
                  <button
                    key={s.id}
                    onClick={() => go(`/admin/students/${s.id}`)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-brand/5"
                  >
                    <span className="font-medium text-slate-700">
                      {s.profile?.fullName ?? "Student"}
                    </span>
                    <span className="text-xs text-slate-400">
                      {s.registrationId}
                    </span>
                  </button>
                ))}

                {res.scholarships?.map((s: any) => (
                  <button
                    key={s.id}
                    onClick={() => go("/admin/scholarships")}
                    className="w-full rounded-lg px-3 py-2.5 text-left text-slate-700 transition-colors hover:bg-brand/5"
                  >
                    🎓 {s.name}
                  </button>
                ))}

                {res.colleges?.map((s: any) => (
                  <button
                    key={s.id}
                    onClick={() => go("/admin/colleges")}
                    className="w-full rounded-lg px-3 py-2.5 text-left text-slate-700 transition-colors hover:bg-brand/5"
                  >
                    🏛 {s.name}
                  </button>
                ))}
              </div>
            )}

            {!loading && !hasResults && (
              <p className="p-4 text-center text-sm text-slate-400">
                No results found
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function PortalLayout({
  kind,
}: {
  kind: "student" | "admin";
}) {
  const { user, logout, can } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();

  const theme =
    kind === "student"
      ? "student"
      : user?.role === "SUPER_ADMIN"
        ? "super"
        : "admin";

  const items = (kind === "student" ? STUDENT_NAV : ADMIN_NAV).filter(
    (i) =>
      i.superOnly
        ? user?.role === "SUPER_ADMIN"
        : i.perm
          ? [i.perm].flat().some(can)
          : true
  );

  const closeMenu = () => setOpen(false);

  const sidebar = (
    <nav className="flex h-full flex-col" aria-label="Sidebar">
      <div className="border-b border-white/10 px-5 py-5">
        <Link to="/" onClick={closeMenu}>
          <Brand light small />
        </Link>
      </div>

      <div className="px-5 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[0.18em] text-white/50">
        {theme === "super"
          ? "Super Admin"
          : theme === "admin"
            ? "Staff Panel"
            : "Student Portal"}
      </div>

      <ul className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {items.map((i) => (
          <li key={i.to}>
            <NavLink
              to={i.to}
              end={i.end}
              onClick={closeMenu}
              className={({ isActive }) =>
                `group relative flex items-center gap-3 overflow-hidden rounded-xl px-3 py-3 text-sm font-medium transition-all duration-200 ${isActive
                  ? "bg-white font-semibold text-brand shadow-lg shadow-black/10"
                  : "text-white/75 hover:translate-x-1 hover:bg-white/10 hover:text-white"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId={`active-nav-${kind}`}
                      className="absolute inset-0 rounded-xl bg-white"
                      transition={{
                        type: "spring",
                        stiffness: 380,
                        damping: 32,
                      }}
                    />
                  )}

                  <span
                    className={`relative z-10 transition-transform duration-200 ${isActive ? "" : "group-hover:scale-110"
                      }`}
                  >
                    {i.icon}
                  </span>

                  <span className="relative z-10">{i.label}</span>

                  {isActive && (
                    <motion.span
                      layoutId={`active-indicator-${kind}`}
                      className="absolute right-2 h-1.5 w-1.5 rounded-full bg-brand"
                    />
                  )}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>

      <div className="border-t border-white/10 p-3">
        <button
          onClick={async () => {
            closeMenu();
            await logout();
            nav("/login");
          }}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-white/75 transition-all duration-200 hover:bg-red-500/20 hover:text-white active:scale-[0.98]"
        >
          <LogOut size={19} />
          Sign out
        </button>
      </div>
    </nav>
  );

  return (
    <div data-theme={theme} className="min-h-screen lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 bg-brand lg:block">
        {sidebar}
      </aside>

      {/* Mobile Sidebar */}
      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-50 lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <button
              className="absolute inset-0 h-full w-full bg-slate-950/50 backdrop-blur-sm"
              onClick={closeMenu}
              aria-label="Close menu"
            />

            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="absolute left-0 top-0 h-full w-72 bg-brand shadow-2xl"
            >
              <button
                onClick={closeMenu}
                className="absolute right-3 top-5 z-20 rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white"
                aria-label="Close sidebar"
              >
                <X size={20} />
              </button>
              {sidebar}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-30 flex items-center gap-3 border-b border-slate-100/80 bg-white/90 px-4 py-3 shadow-sm backdrop-blur-xl md:px-6">
          <button
            className="rounded-xl p-2 text-slate-600 transition hover:bg-slate-100 active:scale-95 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={21} />
          </button>

          {kind === "admin" && <GlobalSearch />}

          <div className="flex-1" />

          <NotificationBell
            to={kind === "student" ? "/student/notifications" : "/admin"}
          />

          <div className="max-w-[160px] text-right leading-tight sm:max-w-none">
            <p className="truncate text-sm font-semibold text-slate-800">
              {user?.fullName ?? user?.loginId}
            </p>
            <p className="mt-1 text-xs text-slate-500">{user?.loginId}</p>
          </div>

          <div className="hidden h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-brand to-indigo-500 text-sm font-bold text-white shadow-md sm:flex">
            {(user?.fullName ?? user?.loginId ?? "U")
              .charAt(0)
              .toUpperCase()}
          </div>
        </header>

        <main className="mx-auto min-h-[calc(100vh-65px)] max-w-7xl p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
