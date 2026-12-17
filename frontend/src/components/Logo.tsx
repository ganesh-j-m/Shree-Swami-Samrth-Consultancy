import { useFetch } from "@/lib/hooks";

/** Official logo mark (graduation cap on globe). Used on dark sidebars / small sizes. */
export function Emblem({ className = "h-10 w-10" }: { className?: string }) {
  return <img src="/logo-mark.png" alt="" className={`${className} object-contain`} width={40} height={40} />;
}

/** Brand lockup. `full` = the complete official logo image (header, login, hero). Otherwise mark + name text.
 *  A custom logo uploaded by the Super Admin is NOT used here; the official logo always wins (it ships with the site). */
export function Brand({ light, small, full }: { light?: boolean; small?: boolean; full?: boolean }) {
  const { data } = useFetch<any>("/public/settings");
  const name = data?.consultancy?.name ?? "Shri Swami Samarth Education Consultancy";
  if (full && !light) return <img src="/logo-full.png" alt={name} className={small ? "h-9 w-auto" : "h-12 w-auto sm:h-14"} width={220} height={49} />;
  return (
    <span className="flex items-center gap-2.5">
      <span className={`flex shrink-0 items-center justify-center rounded-xl ${light ? "bg-white p-1" : ""}`}><Emblem className={small ? "h-8 w-8" : "h-10 w-10"} /></span>
      <span className={`font-display font-bold leading-tight ${small ? "text-[13px]" : "text-base"} ${light ? "text-white" : "text-navy"}`}>
        {name.replace(/ Education Consultancy$/i, "")}
        <span className={`block text-[10px] font-semibold uppercase tracking-[.18em] ${light ? "text-orange-300" : "text-brown"}`}>Education Consultancy</span>
      </span>
    </span>
  );
}
