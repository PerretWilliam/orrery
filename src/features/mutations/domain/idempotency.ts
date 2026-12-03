/** How long a key is remembered: a retry within a day gets the first answer back. */
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const IDEMPOTENCY_MAX_ENTRIES = 10_000;

const KEY = /^[A-Za-z0-9_-]{16,128}$/;

/** A key the caller makes up once per change (a UUID will do) and sends again when it retries the same change. */
export const isIdempotencyKey = (value: unknown): value is string => typeof value === "string" && KEY.test(value);

export type Seen<T> = { kind: "new" } | { kind: "replay"; result: Promise<T> } | { kind: "reused" };

/**
 * Remembers each write by key, with a fingerprint of what it asked for. The same key and the same change get the same
 * result back, even while the first is still running, and nothing is written twice; the same key on another change is
 * `reused`. `check` and `remember` must run with no `await` between them.
 *
 * ponytail: in memory and per process (one replica, like the rate limiter); a table or Redis when several replicas run.
 */
export function createIdempotency<T>({ now, ttlMs = IDEMPOTENCY_TTL_MS, maxEntries = IDEMPOTENCY_MAX_ENTRIES }: { now: () => number; ttlMs?: number; maxEntries?: number }) {
  const entries = new Map<string, { fingerprint: string; at: number; result: Promise<T> }>();

  return {
    check(key: string, fingerprint: string): Seen<T> {
      // Map keeps insertion order, so the oldest entries come first.
      const cutoff = now() - ttlMs;
      for (const [k, entry] of entries) {
        if (entry.at > cutoff) break;
        entries.delete(k);
      }
      const found = entries.get(key);
      if (!found) return { kind: "new" };
      return found.fingerprint === fingerprint ? { kind: "replay", result: found.result } : { kind: "reused" };
    },

    remember(key: string, fingerprint: string, result: Promise<T>): void {
      entries.set(key, { fingerprint, at: now(), result });
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value as string);
    },
  };
}

export type Idempotency<T> = ReturnType<typeof createIdempotency<T>>;
