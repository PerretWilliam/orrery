// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Listed } from "@/features/repos/domain/git-provider";
import { createIssueMirror } from "./mirror";
import type { MirrorStore } from "./store";

const T0 = new Date("2026-03-01T10:00:00Z");
const web = { owner: "acme", name: "web" };
const issue = { number: 4, title: "Crash", state: "open" as const, labels: ["status:todo"], assignees: [], milestone: null, updatedAt: "2026-03-01T09:00:00Z" };
const milestone = { number: 2, title: "v2", description: null, state: "open" as const, dueOn: null, updatedAt: "2026-03-01T09:00:00Z" };
const label = { name: "status:todo", color: "ededed", description: null };
const repository = { id: 11 };

function fakeStore(): { [K in keyof MirrorStore]: ReturnType<typeof vi.fn> } {
  return {
    projectId: vi.fn(async (repo: number | { name: string }) => (repo === 11 || (typeof repo === "object" && repo.name === "web") ? "p-web" : null)),
    projects: vi.fn(async () => [web, { owner: "acme", name: "api" }]),
    purgeNonProjects: vi.fn(async () => {}),
    saveIssues: vi.fn(async () => {}),
    removeIssue: vi.fn(async () => {}),
    saveMilestones: vi.fn(async () => {}),
    removeMilestone: vi.fn(async () => {}),
    replaceLabels: vi.fn(async () => {}),
    saveLabel: vi.fn(async () => {}),
    removeLabel: vi.fn(async () => {}),
    etags: vi.fn(async () => ({ issues: 'W/"i0"', milestones: null, labels: 'W/"l0"' })),
    saveEtags: vi.fn(async () => {}),
    issues: vi.fn(async () => [issue]),
    milestones: vi.fn(async () => [{ ...milestone, openIssues: 1, closedIssues: 0 }]),
    labels: vi.fn(async () => [label]),
  };
}

let store: ReturnType<typeof fakeStore>;
let listTracker: ReturnType<typeof vi.fn>;
let mirror: ReturnType<typeof createIssueMirror>;
beforeEach(() => {
  store = fakeStore();
  listTracker = vi.fn();
  mirror = createIssueMirror({ store: store as unknown as MirrorStore, git: { listTracker } as never, now: () => T0 });
});

describe("applyEvent", () => {
  it("writes each change of a delivery to the project it belongs to", async () => {
    const raw = { number: 4, title: "Crash", state: "open", labels: [{ name: "status:todo" }], assignees: [], milestone: null, updated_at: "2026-03-01T09:00:00Z" };
    await mirror.applyEvent("issues", { action: "labeled", repository, issue: raw });
    expect(store.saveIssues).toHaveBeenCalledWith("p-web", [issue]);
    await mirror.applyEvent("issues", { action: "deleted", repository, issue: raw });
    expect(store.removeIssue).toHaveBeenCalledWith("p-web", 4, "2026-03-01T09:00:00Z");
    const rawMilestone = { number: 2, title: "v2", description: null, state: "open", due_on: null, updated_at: "2026-03-01T09:00:00Z" };
    await mirror.applyEvent("milestone", { action: "edited", repository, milestone: rawMilestone });
    expect(store.saveMilestones).toHaveBeenCalledWith("p-web", [milestone]);
    await mirror.applyEvent("milestone", { action: "deleted", repository, milestone: rawMilestone });
    expect(store.removeMilestone).toHaveBeenCalledWith("p-web", 2, "2026-03-01T09:00:00Z");
    await mirror.applyEvent("label", { action: "edited", repository, label, changes: { name: { from: "todo" } } });
    expect(store.saveLabel).toHaveBeenCalledWith("p-web", label, "todo");
    await mirror.applyEvent("label", { action: "deleted", repository, label });
    expect(store.removeLabel).toHaveBeenCalledWith("p-web", "status:todo");
  });
  it("keeps nothing for a repository that is not a project, such as the far side of a transfer", async () => {
    const raw = { number: 4, title: "x", state: "open", labels: [], assignees: [], milestone: null, updated_at: "2026-03-01T09:00:00Z" };
    await mirror.applyEvent("issues", { action: "transferred", repository, issue: raw, changes: { new_issue: { ...raw, number: 9 }, new_repository: { id: 99 } } });
    expect(store.removeIssue).toHaveBeenCalledWith("p-web", 4, raw.updated_at);
    expect(store.saveIssues).not.toHaveBeenCalled();
  });
  it("changes nothing for an event or payload it does not know", async () => {
    await mirror.applyEvent("issue_comment", { repository });
    await mirror.applyEvent("issues", { nope: true });
    expect(store.projectId).not.toHaveBeenCalled();
  });
});

describe("applying a write made through the hub", () => {
  it("saves GitHub's answer on the project, under the same newest-wins rule", async () => {
    await mirror.applyIssue(web, { ...issue, body: "secret?", url: "u" } as never);
    expect(store.saveIssues).toHaveBeenCalledWith("p-web", [expect.objectContaining({ number: 4 })]);
    await mirror.applyMilestone(web, milestone);
    expect(store.saveMilestones).toHaveBeenCalledWith("p-web", [milestone]);
    await mirror.applyLabel(web, label);
    expect(store.saveLabel).toHaveBeenCalledWith("p-web", label, null);
  });
  it("ignores a repository that is not a project", async () => {
    const other = { owner: "acme", name: "other" };
    await mirror.applyIssue(other, issue);
    await mirror.applyMilestone(other, milestone);
    await mirror.applyLabel(other, label);
    expect(store.saveIssues).not.toHaveBeenCalled();
    expect(store.saveMilestones).not.toHaveBeenCalled();
    expect(store.saveLabel).not.toHaveBeenCalled();
  });
});

describe("sync", () => {
  const found = <T>(items: T[], etag: string): Listed<T> => ({ kind: "found", items, etag });

  it("sends the stored ETags, saves the lists that changed as full lists, and keeps the ETag of the unchanged ones", async () => {
    listTracker.mockImplementation(async (_repo, kind: string) =>
      kind === "issues" ? found([issue], 'W/"i1"') : kind === "milestones" ? found([milestone], 'W/"m1"') : { kind: "unchanged" },
    );
    await mirror.sync(web);
    expect(listTracker.mock.calls).toEqual([
      [web, "issues", 'W/"i0"'],
      [web, "milestones", undefined],
      [web, "labels", 'W/"l0"'],
    ]);
    expect(store.saveIssues).toHaveBeenCalledWith("p-web", [issue], T0);
    expect(store.saveMilestones).toHaveBeenCalledWith("p-web", [milestone], T0);
    expect(store.replaceLabels).not.toHaveBeenCalled();
    expect(store.saveEtags).toHaveBeenCalledWith("p-web", { issues: 'W/"i1"', milestones: 'W/"m1"', labels: 'W/"l0"' }, T0);
    expect(store.purgeNonProjects).not.toHaveBeenCalled();
  });
  it("replaces the labels when their list changed, and keeps a stored ETag that was never set", async () => {
    store.etags.mockResolvedValue({ issues: null, milestones: null, labels: null });
    listTracker.mockImplementation(async (_repo, kind: string) => (kind === "labels" ? found([label], 'W/"l1"') : { kind: "unchanged" }));
    await mirror.sync(web);
    expect(store.replaceLabels).toHaveBeenCalledWith("p-web", [label]);
    expect(store.saveEtags).toHaveBeenCalledWith("p-web", { issues: null, milestones: null, labels: 'W/"l1"' }, T0);
  });
  it("does not poll a repository that is not a project", async () => {
    await mirror.sync({ owner: "acme", name: "other" });
    expect(listTracker).not.toHaveBeenCalled();
  });
  it("purges the repositories that are no longer projects, then polls every project, a failure only logged", async () => {
    const out = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    store.projectId.mockImplementation(async (repo: { name: string }) => `p-${repo.name}`);
    listTracker.mockImplementation(async (repo: { name: string }) => {
      if (repo.name === "web") throw new Error("GitHub is down");
      return { kind: "unchanged" };
    });
    await mirror.sync("all");
    expect(store.purgeNonProjects).toHaveBeenCalledBefore(store.projects);
    expect(store.saveEtags).toHaveBeenCalledWith("p-api", { issues: 'W/"i0"', milestones: null, labels: 'W/"l0"' }, T0);
    expect(out.mock.calls.join("")).toContain("GitHub is down");
    listTracker.mockRejectedValue("odd");
    await mirror.sync("all");
    expect(out.mock.calls.join("")).toContain("unknown error");
    out.mockRestore();
  });
});

describe("reads", () => {
  it("reads a project's issues (filtered), milestones and labels", async () => {
    expect(await mirror.issues(web, { labels: ["status:todo"], milestone: null })).toEqual([issue]);
    expect(store.issues).toHaveBeenCalledWith("p-web", { labels: ["status:todo"], milestone: null });
    await mirror.issues(web);
    expect(store.issues).toHaveBeenLastCalledWith("p-web", {});
    expect(await mirror.milestones(web)).toEqual([{ ...milestone, openIssues: 1, closedIssues: 0 }]);
    expect(await mirror.labels(web)).toEqual([label]);
  });
  it("reads empty for a repository that is not a project", async () => {
    const other = { owner: "acme", name: "other" };
    expect(await mirror.issues(other)).toEqual([]);
    expect(await mirror.milestones(other)).toEqual([]);
    expect(await mirror.labels(other)).toEqual([]);
  });
});
