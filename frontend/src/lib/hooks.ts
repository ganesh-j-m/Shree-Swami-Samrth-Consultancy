
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

export function useFetch<T = any>(
  path: string | null,
  deps: unknown[] = []
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));

  const sequence = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++sequence.current;

    if (!path) {
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const result = await api.get<T>(path);

      if (requestId === sequence.current) {
        setData(result);
      }
    } catch (err) {
      if (requestId === sequence.current) {
        setError(
          err instanceof Error ? err.message : "Failed to load data"
        );
      }
    } finally {
      if (requestId === sequence.current) {
        setLoading(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);

  useEffect(() => {
    load();

    return () => {
      sequence.current += 1;
    };
  }, [load]);

  return {
    data,
    error,
    loading,
    reload: load,
    setData,
  };
}

export function useDebounced<T>(value: T, ms = 300) {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedValue(value);
    }, ms);

    return () => clearTimeout(timer);
  }, [value, ms]);

  return debouncedValue;
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
