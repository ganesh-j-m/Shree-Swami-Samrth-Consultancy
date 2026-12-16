import { useFetch, useTitle } from "@/lib/hooks";
import { Skeleton } from "@/components/ui";
const TITLES = { privacyPolicy: "Privacy policy", terms: "Terms & conditions", refundPolicy: "Refund policy" } as const;
export default function Policies({ kind }: { kind: keyof typeof TITLES }) {
  useTitle(TITLES[kind]);
  const { data, loading } = useFetch<any>("/public/settings");
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-navy">{TITLES[kind]}</h1>
      <div className="card mt-6 p-6">{loading ? <Skeleton className="h-40" /> : <p className="whitespace-pre-line leading-relaxed text-slate-700">{data?.privacy?.[kind]}</p>}</div>
    </div>
  );
}
