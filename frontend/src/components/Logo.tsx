import { useFetch } from "@/lib/hooks";

/** Brand mark. Uses the logo uploaded in Super Admin → Settings if there is one, otherwise a built-in vector emblem. */
export function Emblem({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="14" fill="#1E2B55" />
      <path d="M32 12c4 7 10 10 10 18a10 10 0 0 1-20 0c0-8 6-11 10-18z" fill="#E8701A" />
      <path d="M32 20c2 4 5 6 5 10a5 5 0 0 1-10 0c0-4 3-6 5-10z" fill="#FBD38D" />
      <path d="M12 42c8-3 14-1 20 3 6-4 12-6 20-3v5c-8-3-14-1-20 3-6-4-12-6-20-3z" fill="#C9962B" />
    </svg>
  );
}

export function Brand({ light, small }: { light?: boolean; small?: boolean }) {
  const { data } = useFetch<any>("/public/settings");
  const name = data?.consultancy?.name ?? "Scholarship Consultancy";
  return (
    <span className="flex items-center gap-2.5">
      <LogoImage fallback={<Emblem className={small ? "h-8 w-8" : "h-10 w-10"} />} className={small ? "h-8 w-8" : "h-10 w-10"} />
      <span className={`font-display font-bold leading-tight ${small ? "text-sm" : "text-base"} ${light ? "text-white" : "text-navy"}`}>{name}</span>
    </span>
  );
}

import { useEffect, useState, type ReactNode } from "react";
let logoProbe: Promise<boolean> | null = null; // probe once per page load, not once per Brand render
function LogoImage({ fallback, className }: { fallback: ReactNode; className: string }) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    logoProbe ??= fetch("/api/public/logo", { method: "HEAD" }).then((r) => r.ok).catch(() => false);
    logoProbe.then(setOk);
  }, []);
  if (ok) return <img src="/api/public/logo" alt="Logo" className={`${className} rounded-lg object-contain`} />;
  return <>{fallback}</>;
}
