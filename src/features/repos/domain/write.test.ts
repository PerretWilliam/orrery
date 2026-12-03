import { describe, expect, it } from "vitest";
import { assertUnchanged, UserToken, WRITE_ERRORS, WriteError, writeErrorFor, type WriteErrorCode } from "./write";

describe("write error catalog", () => {
  // Released codes are never renamed or reused: this list only grows.
  it("keeps its stable codes", () => {
    expect(Object.keys(WRITE_ERRORS)).toEqual([
      "write_user_token_required",
      "write_conflict",
      "write_forbidden",
      "write_not_found",
      "write_gone",
      "write_invalid",
      "write_rate_limited",
      "write_host_error",
      "write_unauthenticated",
      "write_origin_invalid",
      "write_permission_missing",
      "write_input_invalid",
      "write_idempotency_key_reused",
      "write_throttled",
      "write_agent_forbidden",
    ]);
  });

  it.each(Object.keys(WRITE_ERRORS))("gives %s a suggested fix", (code) => {
    const error = new WriteError(code as WriteErrorCode, "message");
    expect(error).toMatchObject({ name: "WriteError", code, message: "message", path: "", fix: WRITE_ERRORS[code as WriteErrorCode].fix });
    expect(error.fix.length).toBeGreaterThan(10);
    expect(WRITE_ERRORS[code as WriteErrorCode].status).toBeGreaterThanOrEqual(400);
  });
});

describe("UserToken", () => {
  it("holds a user-to-server token and never prints it", () => {
    const token = UserToken.from("ghu_abc123");
    expect(token.reveal()).toBe("ghu_abc123");
    expect(String(token)).toBe("[user token]");
    expect(JSON.stringify({ token })).toBe('{"token":"[user token]"}');
    expect(Object.keys(token)).toEqual([]);
  });

  it.each(["ghs_installation", "gho_oauth", "ghp_personal", "github_pat_x", "", "ghu_", "ghu_a b", "Bearer ghu_x"])("refuses %j", (value) => {
    expect(() => UserToken.from(value)).toThrow(expect.objectContaining({ code: "write_user_token_required" }));
    try {
      UserToken.from(value);
    } catch (error) {
      if (value) expect((error as Error).message).not.toContain(value);
    }
  });
});

describe("writeErrorFor", () => {
  it.each([
    [403, "12", "write_forbidden"],
    [403, null, "write_forbidden"],
    [401, null, "write_forbidden"],
    [403, "0", "write_rate_limited"],
    [429, null, "write_rate_limited"],
    [404, null, "write_not_found"],
    [410, null, "write_gone"],
    [422, null, "write_invalid"],
    [500, null, "write_host_error"],
    [302, null, "write_host_error"],
  ] as const)("maps %i (remaining %s) to %s", (status, remaining, code) => {
    const error = writeErrorFor(status, remaining, "PATCH /repos/a/b/issues/1");
    expect(error).toBeInstanceOf(WriteError);
    expect(error.code).toBe(code);
    expect(error.message).toBe(`GitHub answered ${status} to PATCH /repos/a/b/issues/1`);
  });
});

describe("assertUnchanged", () => {
  it("accepts the same instant, however it is written", () => {
    expect(() => assertUnchanged("2026-01-01T00:00:00Z", "2026-01-01T00:00:00.000Z", "Issue #1")).not.toThrow();
  });

  it.each([
    ["2026-01-01T00:00:00Z", "2026-01-01T00:00:01Z"],
    ["not a date", "not a date"],
  ])("refuses %s when the item says %s", (expected, actual) => {
    expect(() => assertUnchanged(expected, actual, "Issue #1")).toThrow(expect.objectContaining({ code: "write_conflict", path: "expectedUpdatedAt" }));
  });
});
