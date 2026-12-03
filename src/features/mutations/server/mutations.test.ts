// @vitest-environment node
import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { capabilitiesOf } from "@/features/access/domain/capabilities";
import { createRateLimiter } from "@/features/api/domain/rate-limit";
import type { GitProviderInterface } from "@/features/repos/domain/git-provider";
import { createGitHubProvider, GITHUB_API } from "@/features/repos/server/github";
import { createIdempotency } from "../domain/idempotency";
import { updateIssue, type Mutation } from "../domain/mutation";
import { createMutations, WRITES_PER_MINUTE, type MutationDeps, type MutationResult } from "./mutations";

const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const W = "/repos/acme/web";
const READ_AT = "2026-05-01T00:00:00Z";
const KEY = "k".repeat(20);
const input = { owner: "acme", name: "web", number: 3, expectedUpdatedAt: READ_AT, patch: { state: "closed", title: "Secret plans" } };
const alice = { userId: "u1", login: "alice" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const issue = (over: Record<string, unknown> = {}) => ({
  number: 3,
  title: "Crash",
  body: null,
  state: "open",
  labels: [],
  assignees: [],
  milestone: null,
  updated_at: READ_AT,
  html_url: "https://github.com/acme/web/issues/3",
  ...over,
});

type Routes = Record<string, () => Response>;
const GITHUB: Routes = {
  [`GET ${W}/issues/3`]: () => json(issue()),
  [`PATCH ${W}/issues/3`]: () => json(issue({ state: "closed", title: "Secret plans", updated_at: "2026-05-02T00:00:00Z" })),
};

/** A browser session from this site by alice, who may write, on a repository whose App may write, in front of a fake GitHub. */
function setup({ routes = GITHUB, deps = {} as Partial<MutationDeps>, limit = WRITES_PER_MINUTE } = {}) {
  const calls: { key: string; authorization: string | null; body: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${String(url).replace(GITHUB_API, "")}`;
    calls.push({ key, authorization: new Headers(init?.headers).get("authorization"), body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) });
    return new Map(Object.entries(routes)).get(key)?.() ?? new Response(null, { status: 500 });
  });
  const audit = vi.fn(async () => {});
  const session = vi.fn(async (headers: Headers) => (headers.get("cookie") === "session=alice" ? alice : null));
  const capabilities = vi.fn(async () => capabilitiesOf("write"));
  const canWrite = vi.fn(async () => true);
  const accessToken = vi.fn(async () => "ghu_alice" as string | null);
  const git = createGitHubProvider({ credentials: async () => ({ appId: "1", privateKey }), fetch: fetch as unknown as typeof globalThis.fetch });
  const mutations = createMutations({
    publicOrigin: () => null,
    session,
    capabilities,
    canWrite,
    accessToken,
    git,
    audit,
    limiter: createRateLimiter({ limit }),
    idempotency: createIdempotency<MutationResult<unknown>>({ now: () => 0 }),
    ...deps,
  });
  return { mutations, calls, audit, session, capabilities, canWrite, accessToken };
}

const browser = (over: Record<string, string> = {}) => new Headers({ host: "hub.example.com", origin: "https://hub.example.com", cookie: "session=alice", ...over });
const failure = (code: string, path = "") => ({ ok: false, error: expect.objectContaining({ code, path }) });
const writes = (calls: { key: string }[]) => calls.filter((c) => !c.key.startsWith("GET"));

afterEach(() => vi.restoreAllMocks());

describe("a write through the framework", () => {
  it("edits the issue on GitHub with the person's own token, then audits it without the content", async () => {
    const { mutations, calls, audit, capabilities, canWrite } = setup();
    const result = await mutations.run(browser(), updateIssue, input, KEY);
    expect(result).toEqual({ ok: true, value: expect.objectContaining({ number: 3, state: "closed", title: "Secret plans", updatedAt: "2026-05-02T00:00:00Z" }) });
    expect(calls.map((c) => c.key)).toEqual([`GET ${W}/issues/3`, `PATCH ${W}/issues/3`]);
    expect(calls.every((c) => c.authorization === "Bearer ghu_alice")).toBe(true);
    expect(calls[1].body).toEqual({ state: "closed", title: "Secret plans" });
    expect(capabilities).toHaveBeenCalledWith({ owner: "acme", name: "web" }, "alice");
    expect(canWrite).toHaveBeenCalledWith({ owner: "acme", name: "web" });
    expect(audit).toHaveBeenCalledExactlyOnceWith({ event: "write_performed", actor: "alice", repository: "acme/web", detail: { action: "issue.update", number: "3" } });
    expect(JSON.stringify(audit.mock.calls)).not.toContain("Secret plans");
  });

  it("checks the configured public origin when there is one", async () => {
    const { mutations } = setup({ deps: { publicOrigin: () => "https://hub.example.com" } });
    expect((await mutations.run(browser({ host: "internal:3000" }), updateIssue, input, KEY)).ok).toBe(true);
    expect(await mutations.run(browser({ origin: "https://internal:3000", host: "internal:3000" }), updateIssue, input, "k".repeat(17))).toEqual(failure("write_origin_invalid"));
  });

  it("audits a mutation with no item number with the action alone", async () => {
    const { mutations, audit } = setup();
    const ping: Mutation<{ owner: string; name: string }, string> = {
      action: "test.ping",
      input: updateIssue.input.transform(() => ({ owner: "acme", name: "web" })) as unknown as Mutation<{ owner: string; name: string }, string>["input"],
      target: (i) => ({ repo: i }),
      apply: async () => "pong",
    };
    expect(await mutations.run(browser(), ping, input, KEY)).toEqual({ ok: true, value: "pong" });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ detail: { action: "test.ping" } }));
  });
});

describe("every refusal, before anything reaches GitHub", () => {
  it.each([
    ["no session", browser({ cookie: "" }), "write_unauthenticated", "Sign in to make this change."],
    ["no Origin header", new Headers({ host: "hub.example.com", cookie: "session=alice" }), "write_origin_invalid", "The change was not sent from this site."],
    ["a foreign Origin", browser({ origin: "https://evil.example" }), "write_origin_invalid", "The change was not sent from this site."],
  ])("refuses %s", async (_, headers, code, message) => {
    const { mutations, calls, audit, capabilities } = setup();
    const result = await mutations.run(headers, updateIssue, input, KEY);
    expect(result).toEqual({ ok: false, error: { code, path: "", message, fix: expect.any(String), status: code === "write_unauthenticated" ? 401 : 403 } });
    expect(calls).toEqual([]);
    expect(capabilities).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it.each([
    ["a valid agent token", new Headers({ authorization: "Bearer orr_alice" })],
    ["an agent token next to a valid session", browser({ authorization: "Bearer orr_alice" })],
    ["any Authorization header", browser({ authorization: "" })],
  ])("never lets an agent write directly: refuses %s", async (_, headers) => {
    const { mutations, calls, session, capabilities, audit } = setup();
    expect(await mutations.run(headers, updateIssue, input, KEY)).toEqual({
      ok: false,
      error: { code: "write_agent_forbidden", path: "", message: "Agents create proposals; a person approves them.", fix: expect.any(String), status: 403 },
    });
    expect(session).not.toHaveBeenCalled();
    expect(capabilities).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
  });

  it.each([
    ["a read user", "read", "write_forbidden", 403, "Your access to this repository does not allow changes."],
    ["a triage user", "triage", "write_forbidden", 403, "Your access to this repository does not allow changes."],
    ["someone with no access, or excluded by the policy", "none", "write_not_found", 404, "No such repository, or you may not see it."],
  ])("refuses %s", async (_, permission, code, status, message) => {
    const { mutations, calls, canWrite } = setup({ deps: { capabilities: async () => capabilitiesOf(permission) } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual({ ok: false, error: { code, path: "", message, fix: expect.any(String), status } });
    expect(calls).toEqual([]);
    expect(canWrite).not.toHaveBeenCalled();
  });

  it("fails closed when the access check itself fails", async () => {
    const { mutations, calls } = setup({ deps: { capabilities: async () => Promise.reject(new Error("GitHub down")) } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual(failure("write_not_found"));
    expect(calls).toEqual([]);
  });

  it.each([
    ["says no", async () => false],
    ["cannot tell", async () => Promise.reject(new Error("down"))],
  ])("refuses when the App's write permission check %s", async (_, canWrite) => {
    const { mutations, calls } = setup({ deps: { canWrite } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual({
      ok: false,
      error: { code: "write_permission_missing", path: "", message: "The GitHub App installed on this repository may not write issues and pull requests yet.", fix: expect.any(String), status: 403 },
    });
    expect(calls).toEqual([]);
  });

  it("refuses an input that is too big, with its path, before checking access", async () => {
    const { mutations, calls, capabilities } = setup();
    const result = await mutations.run(browser(), updateIssue, { ...input, patch: { body: "x".repeat(64 * 1024 + 1) } }, KEY);
    expect(result).toEqual({ ok: false, error: { code: "write_input_invalid", path: "patch.body", message: "At most 65536 bytes", fix: expect.any(String), status: 400 } });
    expect(capabilities).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("refuses a title over 256 characters", async () => {
    const { mutations } = setup();
    expect(await mutations.run(browser(), updateIssue, { ...input, patch: { title: "x".repeat(257) } }, KEY)).toEqual(failure("write_input_invalid", "patch.title"));
  });

  it.each([undefined, "short", 42])("refuses the idempotency key %j", async (key) => {
    const { mutations, calls } = setup();
    expect(await mutations.run(browser(), updateIssue, input, key)).toEqual({
      ok: false,
      error: { code: "write_input_invalid", path: "idempotencyKey", message: "Send an idempotency key of 16 to 128 letters, digits, - or _.", fix: expect.any(String), status: 400 },
    });
    expect(calls).toEqual([]);
  });

  it("refuses when GitHub no longer renews the person's token", async () => {
    const { mutations, calls, audit } = setup({ deps: { accessToken: async () => null } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual({
      ok: false,
      error: { code: "write_unauthenticated", path: "", message: "GitHub no longer renews your access: sign in again.", fix: expect.any(String), status: 401 },
    });
    expect(calls).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
  });

  it("never writes with an installation token", async () => {
    const { mutations, calls } = setup({ deps: { accessToken: async () => "ghs_installation" } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual(failure("write_user_token_required"));
    expect(calls).toEqual([]);
  });
});

describe("double submissions", () => {
  it("writes once for two identical requests, even sent together, and gives both the same result", async () => {
    const { mutations, calls, audit } = setup();
    const [first, second] = await Promise.all([mutations.run(browser(), updateIssue, input, KEY), mutations.run(browser(), updateIssue, input, KEY)]);
    const third = await mutations.run(browser(), updateIssue, input, KEY);
    expect(first.ok).toBe(true);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(writes(calls)).toHaveLength(1);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("refuses the same key for a different change", async () => {
    const { mutations, calls } = setup();
    await mutations.run(browser(), updateIssue, input, KEY);
    expect(await mutations.run(browser(), updateIssue, { ...input, patch: { state: "open" } }, KEY)).toEqual({
      ok: false,
      error: { code: "write_idempotency_key_reused", path: "idempotencyKey", message: "This idempotency key was already used for another change.", fix: expect.any(String), status: 422 },
    });
    expect(writes(calls)).toHaveLength(1);
  });

  it("keeps each user's keys apart", async () => {
    const bob = { userId: "u2", login: "bob" };
    const { mutations, calls } = setup({ deps: { session: async (h: Headers) => (h.get("cookie") === "session=bob" ? bob : alice) } });
    await mutations.run(browser(), updateIssue, input, KEY);
    expect((await mutations.run(browser({ cookie: "session=bob" }), updateIssue, { ...input, patch: { state: "open" } }, KEY)).ok).toBe(true);
    expect(writes(calls)).toHaveLength(2);
  });

  it("does not replay for someone who lost access since", async () => {
    let permission = "write";
    const { mutations } = setup({ deps: { capabilities: async () => capabilitiesOf(permission) } });
    await mutations.run(browser(), updateIssue, input, KEY);
    permission = "read";
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual(failure("write_forbidden"));
  });
});

describe("rate limit", () => {
  it("refuses a user's writes past the limit, and not another user's", async () => {
    expect(WRITES_PER_MINUTE).toBe(30);
    const bob = { userId: "u2", login: "bob" };
    const { mutations, calls } = setup({ limit: 2, deps: { session: async (h: Headers) => (h.get("cookie") === "session=bob" ? bob : alice) } });
    expect((await mutations.run(browser(), updateIssue, input, "k1".repeat(8))).ok).toBe(true);
    expect((await mutations.run(browser(), updateIssue, input, "k2".repeat(8))).ok).toBe(true);
    expect(await mutations.run(browser(), updateIssue, input, "k3".repeat(8))).toEqual({
      ok: false,
      error: { code: "write_throttled", path: "", message: "More than 30 changes in a minute.", fix: expect.any(String), status: 429 },
    });
    // A retry of a write already done is not a new write.
    expect((await mutations.run(browser(), updateIssue, input, "k1".repeat(8))).ok).toBe(true);
    expect((await mutations.run(browser({ cookie: "session=bob" }), updateIssue, input, "k3".repeat(8))).ok).toBe(true);
    expect(writes(calls)).toHaveLength(3);
  });
});

describe("what GitHub answers", () => {
  it("passes write_conflict on as it is, without writing or auditing", async () => {
    const { mutations, calls, audit } = setup({ routes: { [`GET ${W}/issues/3`]: () => json(issue({ updated_at: "2026-05-01T00:05:00Z" })) } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual({
      ok: false,
      error: {
        code: "write_conflict",
        path: "expectedUpdatedAt",
        message: "Issue #3 changed since it was read (expected 2026-05-01T00:00:00Z, now 2026-05-01T00:05:00Z).",
        fix: expect.any(String),
        status: 409,
      },
    });
    expect(writes(calls)).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
  });

  it("passes GitHub's refusal on", async () => {
    const { mutations } = setup({ routes: { ...GITHUB, [`PATCH ${W}/issues/3`]: () => new Response(null, { status: 403 }) } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual(failure("write_forbidden"));
  });

  it("turns anything unexpected into write_host_error, logging the action and never the error", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const git = { updateIssue: async () => Promise.reject(new Error("boom ghu_alice")) } as unknown as GitProviderInterface;
    const { mutations } = setup({ deps: { git } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual({
      ok: false,
      error: { code: "write_host_error", path: "", message: "The change could not be made.", fix: expect.any(String), status: 502 },
    });
    const logged = stderr.mock.calls.map((c) => String(c[0])).join("");
    expect(logged).toContain('"msg":"write failed unexpectedly"');
    expect(logged).toContain('"action":"issue.update"');
    expect(logged).not.toContain("ghu_alice");
  });

  it("fails closed when the session check itself throws", async () => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { mutations, calls } = setup({ deps: { session: async () => Promise.reject(new Error("db down")) } });
    expect(await mutations.run(browser(), updateIssue, input, KEY)).toEqual(failure("write_host_error"));
    expect(calls).toEqual([]);
  });
});
