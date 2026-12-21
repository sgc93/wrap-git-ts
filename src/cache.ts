export interface CacheStore {
  /** May return a promise. */
  get(key: string): unknown;
  set(key: string, value: unknown, ttlMs: number): void | Promise<void>;
}

/** Least-recently-used in-memory store. */
export const memoryCache = (maxEntries = 200): CacheStore => {
  const entries = new Map<string, { value: unknown; expires: number }>();
  return {
    get(key) {
      const hit = entries.get(key);
      if (!hit) return undefined;
      entries.delete(key);
      if (hit.expires <= Date.now()) return undefined;
      entries.set(key, hit);
      return hit.value;
    },
    set(key, value, ttlMs) {
      entries.delete(key);
      entries.set(key, { value, expires: Date.now() + ttlMs });
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
    }
  };
};
