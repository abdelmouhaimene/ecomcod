/**
 * Small in-memory TTL cache shared by adapters, mainly so checkout quotes do
 * not spend carrier quota (Yalidine allows 50 calls/minute). Concurrent
 * lookups of the same key share one in-flight request.
 *
 * In-memory is enough for a single shipping instance; swap for Redis if the
 * service is ever scaled out.
 */
export interface ProviderCache {
  getOrSet<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T>;
  /** Drops every key starting with `prefix`. */
  invalidate(prefix: string): void;
}

interface Entry {
  expiresAt: number;
  value: Promise<unknown>;
}

const MAX_ENTRIES = 5000;

export class MemoryProviderCache implements ProviderCache {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly now: () => number = Date.now) {}

  getOrSet<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const current = this.entries.get(key);
    if (current && current.expiresAt > this.now()) return current.value as Promise<T>;

    const value = load();
    this.entries.set(key, { expiresAt: this.now() + ttlMs, value });
    // Failures are not cached.
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    this.evict();
    return value;
  }

  invalidate(prefix: string): void {
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) this.entries.delete(key);
    }
  }

  private evict(): void {
    if (this.entries.size <= MAX_ENTRIES) return;
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
    // Still too big: drop the oldest insertions.
    for (const key of this.entries.keys()) {
      if (this.entries.size <= MAX_ENTRIES) break;
      this.entries.delete(key);
    }
  }
}
