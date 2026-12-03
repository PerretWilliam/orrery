// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { InstallationSummary, RepoSummary } from "../domain/git-provider";
import { createWriteAccess, INSTALLATIONS_TTL_MS } from "./write-access";

const FULL = { issues: "write", pull_requests: "write" };
const REPO = { owner: "acme", name: "web" };
const summary: RepoSummary = { githubId: 1, installationId: 7, owner: "acme", name: "web", defaultBranch: "main", isPrivate: true, archived: false };
const inst = (over: Partial<InstallationSummary> = {}): InstallationSummary => ({ id: 7, accountLogin: "acme", accountType: "Organization", suspended: false, permissions: FULL, ...over });

function setup({ installations = [inst()], app = { slug: "orrery", ownerLogin: "acme", ownerType: "Organization", permissions: FULL }, found = true } = {}) {
  const clock = { value: 0 };
  const git = { getApp: vi.fn(async () => app), listInstallations: vi.fn(async () => installations) };
  const store = { find: vi.fn(async () => (found ? { summary, stored: { configFile: null, configEtag: null, configSha: null, configIssues: null } } : null)) };
  return { access: createWriteAccess({ git, store, now: () => clock.value }), git, store, clock };
}

describe("canWrite", () => {
  it("is yes when the repository's installation grants the writes", async () => expect(await setup().access.canWrite(REPO)).toBe(true));
  it.each([
    ["the owner has not accepted yet", [inst({ permissions: { issues: "read", pull_requests: "write" } })]],
    ["the installation reports no permissions", [inst({ permissions: undefined })]],
    ["the installation is suspended", [inst({ suspended: true })]],
    ["the installation is gone", [inst({ id: 8 })]],
  ])("is no when %s", async (_, installations) => expect(await setup({ installations }).access.canWrite(REPO)).toBe(false));
  it("is no for a repository the hub does not know", async () => expect(await setup({ found: false }).access.canWrite(REPO)).toBe(false));
  it("fails closed when GitHub or the database cannot answer", async () => {
    const down = setup();
    down.git.listInstallations.mockRejectedValue(new Error("GitHub answered 502"));
    expect(await down.access.canWrite(REPO)).toBe(false);
    const db = setup();
    db.store.find.mockRejectedValue(new Error("db down"));
    expect(await db.access.canWrite(REPO)).toBe(false);
  });
  it("asks GitHub at most once a minute, and again right after a failure", async () => {
    const { access, git, clock } = setup();
    await access.canWrite(REPO);
    clock.value = INSTALLATIONS_TTL_MS - 1;
    await access.canWrite(REPO);
    expect(git.listInstallations).toHaveBeenCalledTimes(1);
    clock.value = INSTALLATIONS_TTL_MS;
    git.listInstallations.mockRejectedValueOnce(new Error("down"));
    expect(await access.canWrite(REPO)).toBe(false);
    expect(await access.canWrite(REPO)).toBe(true);
    expect(git.listInstallations).toHaveBeenCalledTimes(3);
  });
});

describe("requireWrite", () => {
  it("lets a write through", async () => expect(await setup().access.requireWrite(REPO)).toBeNull());
  it("answers write_permission_missing otherwise", async () => {
    const response = await setup({ found: false }).access.requireWrite(REPO);
    expect(response?.status).toBe(403);
    expect((await response!.json()).errors[0].code).toBe("write_permission_missing");
  });
});

describe("status", () => {
  it("reports the App's missing permissions and every installation's state with its settings link", async () => {
    const { access } = setup({
      app: { slug: "orrery", ownerLogin: "octo", ownerType: "User", permissions: { issues: "write", pull_requests: "read" } },
      installations: [inst(), inst({ id: 8, accountLogin: "octo", accountType: "User", permissions: {} })],
    });
    expect(await access.status()).toEqual({
      app: { missing: ["pull_requests"], settingsUrl: "https://github.com/settings/apps/orrery/permissions" },
      installations: [
        { id: 7, accountLogin: "acme", state: "ready", settingsUrl: "https://github.com/organizations/acme/settings/installations/7" },
        { id: 8, accountLogin: "octo", state: "missing", settingsUrl: "https://github.com/settings/installations/8" },
      ],
    });
  });
  it("is null when GitHub cannot be asked", async () => {
    const { access, git } = setup();
    git.getApp.mockRejectedValue(new Error("not set up"));
    expect(await access.status()).toBeNull();
  });
});
