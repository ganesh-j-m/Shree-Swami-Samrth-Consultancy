export function FySelect({ years, value, onChange }: { years: { fy: number; label: string }[]; value: number | undefined; onChange(v: number): void }) {
  return <label className="flex items-center gap-2 text-sm font-semibold text-slate-600">Year (May–April)<select className="input w-auto py-1.5" value={value ?? ""} onChange={(e) => onChange(Number(e.target.value))}>{years.map((y) => <option key={y.fy} value={y.fy}>{y.label}</option>)}</select></label>;
}
