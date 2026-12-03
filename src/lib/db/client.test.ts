import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "./client";

afterEach(() => vi.restoreAllMocks());

describe("createDb", () => {
  it("builds a lazy pool (no connection until the first query)", async () => {
    const { db, pool } = createDb("postgres://user:pass@localhost:1/none");
    expect(db).toBeDefined();
    await pool.end();
  });

  it("logs an idle client error instead of crashing the process", async () => {
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const { pool } = createDb("postgres://user:pass@localhost:1/none");
    expect(() => pool.emit("error", Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" }))).not.toThrow();
    expect(write.mock.calls[0][0]).toContain('"code":"57P01"');
    await pool.end();
  });
});
