import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { Brand } from "@/components/Logo";
import { useAuth, homeFor } from "@/lib/auth";
import { useFetch } from "@/lib/hooks";

export default function PublicLayout() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const { data: s } = useFetch<any>("/public/settings");
  const loc = useLocation();
  useEffect(() => { const d = s?.website?.seoDescription; if (d) document.querySelector('meta[name="description"]')?.setAttribute("content", d); }, [s]);
  const links = [["/#about", "About"], ["/#founder", "Founder"], ["/#how", "How it works"], ["/scholarships", "Scholarships"], ["/#stories", "Success stories"], ["/#faq", "FAQ"], ["/#contact", "Contact"], ["/verify", "Verify certificate"]];
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <Link to="/" aria-label="Home"><Brand full /></Link>
          <nav className="hidden items-center gap-5 text-sm font-medium text-slate-600 lg:flex" aria-label="Main">
            {links.map(([to, l]) => to.startsWith("/#") ? <a key={to} href={to} className="relative transition hover:text-brand after:absolute after:-bottom-1 after:left-0 after:h-0.5 after:w-0 after:bg-brand after:transition-all hover:after:w-full">{l}</a> : <NavLink key={to} to={to} className={({ isActive }) => (isActive ? "text-brand" : "hover:text-brand")}>{l}</NavLink>)}
          </nav>
          <div className="hidden items-center gap-2 lg:flex">
            {user ? <Link to={homeFor(user.role)} className="btn-primary">Open dashboard</Link> : (<><Link to="/login" className="btn-secondary">Login</Link><Link to="/register" className="btn-primary">{s?.website?.heroPrimaryCta || "Register now"}</Link></>)}
          </div>
          <button className="lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>{open ? <X /> : <Menu />}</button>
        </div>
        {open && (
          <div className="space-y-1 border-t bg-white px-4 py-3 lg:hidden">
            {links.map(([to, l]) => <a key={to} href={to} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 text-sm font-medium hover:bg-slate-50">{l}</a>)}
            <div className="flex gap-2 pt-2">{user ? <Link to={homeFor(user.role)} className="btn-primary flex-1">Dashboard</Link> : (<><Link to="/login" className="btn-secondary flex-1">Login</Link><Link to="/register" className="btn-primary flex-1">Register</Link></>)}</div>
          </div>
        )}
      </header>
      <main key={loc.pathname} className="page-in flex-1"><Outlet /></main>
      <footer className="border-t-4 border-saffron bg-navy-900 text-slate-300">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 md:grid-cols-3">
          <div><Brand light /><p className="mt-3 text-sm text-slate-400">{s?.consultancy?.tagline}</p>{s?.website?.footerText && <p className="mt-2 text-xs text-slate-400">{s.website.footerText}</p>}</div>
          <div className="text-sm"><p className="mb-2 font-semibold text-white">Quick links</p>
            <ul className="space-y-1"><li><Link to="/privacy">Privacy policy</Link></li><li><Link to="/terms">Terms &amp; conditions</Link></li><li><Link to="/refund-policy">Refund policy</Link></li><li><Link to="/verify">Verify a certificate</Link></li></ul></div>
          <div className="text-sm"><p className="mb-2 font-semibold text-white">Contact</p>
            <p>{s?.consultancy?.address}</p><p>{s?.consultancy?.phone}</p><p>{s?.consultancy?.email}</p><p className="mt-2 flex flex-wrap gap-3">{Object.entries(s?.consultancy?.social ?? {}).filter(([, u]) => u).map(([k, u]) => <a key={k} href={String(u)} target="_blank" rel="noopener noreferrer" className="capitalize underline-offset-2 hover:text-saffron hover:underline">{k}</a>)}</p></div>
        </div>
        <div className="border-t border-white/10 px-4 py-4 text-center text-xs text-slate-400">
          © {new Date().getFullYear()} {s?.consultancy?.name}. This is a private consultancy. Registration with us is not a government registration and does not guarantee any scholarship.
        </div>
      </footer>
    </div>
  );
}
