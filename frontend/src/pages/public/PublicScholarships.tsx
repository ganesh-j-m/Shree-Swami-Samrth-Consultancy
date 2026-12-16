import { useState } from "react";
import { Link } from "react-router-dom";
import { Calendar } from "lucide-react";
import { useFetch, useTitle } from "@/lib/hooks";
import { qs } from "@/lib/api";
import { date, daysLeft, inr, title } from "@/lib/format";
import { Badge, DemoTag, Empty, Skeleton } from "@/components/ui";

export default function PublicScholarships() {
  useTitle("Scholarships");
  const [cat, setCat] = useState("");
  const [page, setPage] = useState(1);
  const { data, loading } = useFetch<any>("/public/scholarships" + qs({ category: cat, page, pageSize: 9 }), []);
  const cats = ["PRIVATE", "COLLEGE", "CORPORATE", "MERIT_BASED", "NEED_BASED", "INSTITUTIONAL"];
  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      <h1 className="text-3xl font-bold text-navy">Scholarship opportunities</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-500">Browse opportunities we track. Listing here is not a guarantee of selection. Log in to apply and track your status.</p>
      <div className="mt-6 flex flex-wrap gap-2">
        {["", ...cats].map((c) => <button key={c} onClick={() => { setCat(c); setPage(1); }} className={`rounded-full px-4 py-1.5 text-sm font-medium ${cat === c ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{c ? title(c) : "All"}</button>)}
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading && !data ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-44" />) : data?.items.map((s: any) => {
          const d = daysLeft(s.deadline);
          return (
            <div key={s.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-2"><h3 className="font-bold text-slate-900">{s.name}<DemoTag show={s.isDemo} /></h3><Badge status={s.status} /></div>
              <p className="mt-1 text-xs text-slate-500">{s.provider} · {title(s.category)}</p>
              <p className="mt-3 line-clamp-3 text-sm text-slate-600">{s.eligibility}</p>
              <div className="mt-auto flex items-center justify-between pt-4 text-sm">
                <span className="font-bold text-brand">{s.amount ? inr(s.amount) : "Varies"}</span>
                <span className="flex items-center gap-1 text-xs text-slate-500"><Calendar size={14} />{date(s.deadline)}{d !== null && d >= 0 && d <= 14 ? <b className="text-red-600"> · {d}d left</b> : null}</span>
              </div>
            </div>
          );
        })}
      </div>
      {data?.items.length === 0 && <Empty text="No scholarships in this category right now." />}
      {data && data.totalPages > 1 && <div className="mt-6 flex justify-center gap-2"><button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><button className="btn-secondary" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</button></div>}
      <div className="mt-10 text-center"><Link to="/register" className="btn-primary">Register to apply</Link></div>
    </div>
  );
}
