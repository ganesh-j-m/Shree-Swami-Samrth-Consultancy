/** Small in-memory cache for read-only data that many visitors request (landing page numbers, reference lists).
 *  With a remote database (e.g. Neon) every query costs an internet round trip, so serving these from memory makes the site feel instant.
 *  Entries expire after `ttlMs` and the whole cache is cleared after any write request (see app.ts). Single-server only. */
const store = new Map<string, { exp: number; value: unknown }>();

export async function memo<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.exp > Date.now()) return hit.value as T;
  const value = await load();
  store.set(key, { exp: Date.now() + ttlMs, value });
  return value;
}
export const clearMemo = () => store.clear();
