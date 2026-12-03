// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createIdempotency, IDEMPOTENCY_MAX_ENTRIES, IDEMPOTENCY_TTL_MS, isIdempotencyKey } from "./idempotency";

describe("isIdempotencyKey", () => {
  it.each(["0123456789abcdef", "a".repeat(128), "550e8400-e29b-41d4-a716-446655440000", "under_score-AND-dash"])("takes %j", (key) => {
    expect(isIdempotencyKey(key)).toBe(true);
  });
  it.each(["a".repeat(15), "a".repeat(129), "has space in it!!", "0123456789abcdef\n", "!0123456789abcdef", "", 1234567890123456, null, undefined])("refuses %j", (key) => {
    expect(isIdempotencyKey(key)).toBe(false);
  });
});

describe("createIdempotency", () => {
  const setup = (maxEntries?: number) => {
    const clock = { now: 0 };
    return { clock, store: createIdempotency<string>({ now: () => clock.now, maxEntries }) };
  };

  it("remembers a day by default and at most 10 000 keys", () => {
    expect(IDEMPOTENCY_TTL_MS).toBe(86_400_000);
    expect(IDEMPOTENCY_MAX_ENTRIES).toBe(10_000);
  });

  it("gives the first result back for the same key and change", async () => {
    const { store } = setup();
    expect(store.check("k", "f")).toEqual({ kind: "new" });
    const result = Promise.resolve("done");
    store.remember("k", "f", result);
    const seen = store.check("k", "f");
    expect(seen.kind).toBe("replay");
    expect(seen.kind === "replay" && (await seen.result)).toBe("done");
  });

  it("tells a key reused for another change apart", () => {
    const { store } = setup();
    store.remember("k", "f", Promise.resolve("done"));
    expect(store.check("k", "other")).toEqual({ kind: "reused" });
    expect(store.check("k2", "f")).toEqual({ kind: "new" });
  });

  it("forgets a key once the day is over, and only then", () => {
    const { store, clock } = setup();
    store.remember("old", "f", Promise.resolve("a"));
    clock.now = 1000;
    store.remember("young", "f", Promise.resolve("b"));
    clock.now = IDEMPOTENCY_TTL_MS - 1;
    expect(store.check("old", "f").kind).toBe("replay");
    clock.now = IDEMPOTENCY_TTL_MS;
    expect(store.check("old", "f").kind).toBe("new");
    expect(store.check("young", "f").kind).toBe("replay");
    clock.now = IDEMPOTENCY_TTL_MS + 1000;
    expect(store.check("young", "f").kind).toBe("new");
  });

  it("drops the oldest key past the cap", () => {
    const { store } = setup(2);
    store.remember("a", "f", Promise.resolve("a"));
    store.remember("b", "f", Promise.resolve("b"));
    expect(store.check("a", "f").kind).toBe("replay");
    store.remember("c", "f", Promise.resolve("c"));
    expect(store.check("a", "f").kind).toBe("new");
    expect(store.check("b", "f").kind).toBe("replay");
    expect(store.check("c", "f").kind).toBe("replay");
  });
});
