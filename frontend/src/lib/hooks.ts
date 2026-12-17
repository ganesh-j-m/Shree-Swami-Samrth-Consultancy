import { useCallback, useEffect, useRef, useState } from "react";
import { api, getCache } from "./api";

export function useFetch<T = any>(path: string | null, deps: unknown[] = []) {
  const cached = path ? (getCache.get(path) as T | undefined) : undefined;
  const [data, setData] = useState<T | null>(cached ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path && cached === undefined);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const my = ++seq.current;
    const hit = getCache.get(path);
    if (hit !== undefined) setData(hit as T); // show cached data immediately, refresh below
    else setLoading(true);
    try {
      const d = await api.get<T>(path);
      if (my === seq.current) { setData(d); setError(null); }
    } catch (e) {
      if (my === seq.current) setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      if (my === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load, setData };
}

export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function useTitle(t: string) {
  useEffect(() => { document.title = t; }, [t]);
}
