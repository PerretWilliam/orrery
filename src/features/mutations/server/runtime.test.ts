// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MutationDeps } from "./mutations";

const capabilities = vi.fn(async () => new Set(["view", "write"]));
const record = vi.fn(async () => {});
const currentViewer = vi.fn(async (headers: Headers) => (headers.get("cookie") ? { userId: "u1", login: "alice", image: "x" } : null));
const accessToken = vi.fn(async (userId: string) => (userId === "u1" ? { ok: true, token: "ghu_alice" } : { ok: false }));
const getAuthContext = vi.fn(async (headers: Headers) => (headers.get("host") ? { service: { accessToken } } : null));
const git = { updateIssue: vi.fn() };
const canWrite = vi.fn(async () => false);
vi.mock("@/features/access/server/runtime", () => ({ getAccessPolicy: () => ({ capabilities }) }));
vi.mock("@/features/audit/server/runtime", () => ({ getAudit: () => ({ record }) }));
vi.mock("@/features/auth/server/runtime", () => ({ currentViewer: (h: Headers) => currentViewer(h), getAuthContext: (h: Headers) => getAuthContext(h) }));
vi.mock("@/features/repos/server/runtime", () => ({ getGitProvider: () => git, getWriteAccess: () => ({ canWrite }) }));
const captured: { deps?: MutationDeps } = {};
vi.mock("./mutations", async (original) => {
  const actual = await original<typeof import("./mutations")>();
  return { ...actual, createMutations: (deps: MutationDeps) => ((captured.deps = deps), actual.createMutations(deps)) };
});

import { editIssue, getMutations } from "./runtime";

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});
const repo = { owner: "acme", name: "web" };
const input = { owner: "acme", name: "web", number: 3, expectedUpdatedAt: "2026-05-01T00:00:00Z", patch: { title: "x" } };

describe("getMutations", () => {
  it("is one framework per process", () => {
    expect(getMutations()).toBe(getMutations());
  });

  it("refuses every write while the App installed on the repository may not write", async () => {
    const headers = new Headers({ host: "hub.example.com", origin: "https://hub.example.com", cookie: "s=1" });
    expect(await editIssue(headers, input, "k".repeat(16))).toMatchObject({ ok: false, error: { code: "write_permission_missing" } });
    expect(capabilities).toHaveBeenCalledWith(repo, "alice");
    expect(git.updateIssue).not.toHaveBeenCalled();
  });

  it("wires sessions, access, the audit log and the person's GitHub token", async () => {
    getMutations();
    const deps = captured.deps!;
    expect(deps.publicOrigin()).toBeNull();
    vi.stubEnv("ORRERY_PUBLIC_URL", "https://hub.example.com/path");
    expect(deps.publicOrigin()).toBe("https://hub.example.com");

    expect(await deps.session(new Headers({ cookie: "s=1" }))).toEqual({ userId: "u1", login: "alice" });
    expect(await deps.session(new Headers())).toBeNull();
    expect(await deps.capabilities(repo, "alice")).toEqual(new Set(["view", "write"]));
    expect(await deps.canWrite(repo)).toBe(false);
    expect(canWrite).toHaveBeenCalledWith(repo);

    const host = new Headers({ host: "hub.example.com" });
    expect(await deps.accessToken(host, "u1")).toBe("ghu_alice");
    expect(await deps.accessToken(host, "u2")).toBeNull();
    expect(await deps.accessToken(new Headers(), "u1")).toBeNull();

    await deps.audit({ event: "write_performed", actor: "alice" });
    expect(record).toHaveBeenCalledWith({ event: "write_performed", actor: "alice" });
    expect(deps.git).toBe(git);
    expect(deps.limiter.take("u1").ok).toBe(true);
    expect(deps.idempotency.check("k", "f")).toEqual({ kind: "new" });
  });
});
