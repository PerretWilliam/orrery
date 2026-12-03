import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MirrorIssue, MirrorMilestone } from "@/features/issues/domain/mirror";
import { createMirrorStore } from "@/features/issues/server/drizzle-store";
import { createDb } from "@/lib/db/client";
import { runMigrations } from "@/lib/db/migrate";
import * as s from "@/lib/db/schema";

let container: StartedPostgreSqlContainer;
let ctx: ReturnType<typeof createDb>;
let store: ReturnType<typeof createMirrorStore>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  ctx = createDb(container.getConnectionUri());
  await runMigrations(ctx.db);
  store = createMirrorStore(ctx.db);
});
afterAll(async () => {
  await ctx?.pool.end();
  await container?.stop();
});

let web: string;
beforeEach(async () => {
  await ctx.db.execute(sql`truncate github_installations cascade`);
  await ctx.db.insert(s.githubInstallations).values({ id: 1, accountLogin: "acme", accountType: "Organization" });
  const rows = await ctx.db
    .insert(s.repositories)
    .values([
      { githubId: 11, installationId: 1, owner: "acme", name: "web", defaultBranch: "main", isPrivate: true, configFile: ".hub.yml" },
      { githubId: 12, installationId: 1, owner: "acme", name: "plain", defaultBranch: "main", isPrivate: true },
    ])
    .returning({ id: s.repositories.id, name: s.repositories.name });
  web = rows.find((r) => r.name === "web")!.id;
});

const at = (minute: number) => `2026-03-01T10:${String(minute).padStart(2, "0")}:00.000Z`;
const issue = (number: number, minute: number, over: Partial<MirrorIssue> = {}): MirrorIssue => ({
  number,
  title: `#${number}`,
  state: "open",
  labels: [],
  assignees: [],
  milestone: null,
  updatedAt: at(minute),
  ...over,
});
const milestone = (number: number, minute: number, over: Partial<MirrorMilestone> = {}): MirrorMilestone => ({
  number,
  title: `m${number}`,
  description: null,
  state: "open",
  dueOn: null,
  updatedAt: at(minute),
  ...over,
});
const titles = async () => (await store.issues(web, {})).map((i) => i.title);

describe("projects", () => {
  it("finds a project by GitHub id or by name (any case), never a repository without a config", async () => {
    expect(await store.projectId(11)).toBe(web);
    expect(await store.projectId({ owner: "ACME", name: "Web" })).toBe(web);
    expect(await store.projectId(12)).toBeNull();
    expect(await store.projectId({ owner: "acme", name: "plain" })).toBeNull();
    expect(await store.projects()).toEqual([{ owner: "acme", name: "web" }]);
  });
  it("purges the mirror of a repository that is no longer a project, and keeps the others", async () => {
    await store.saveIssues(web, [issue(1, 0)]);
    await store.saveMilestones(web, [milestone(1, 0)]);
    await store.saveLabel(web, { name: "bug", color: "d73a4a", description: null }, null);
    await store.saveEtags(web, { issues: "e", milestones: null, labels: null }, new Date(at(0)));
    await store.purgeNonProjects();
    expect(await titles()).toEqual(["#1"]);
    await ctx.db.update(s.repositories).set({ configFile: null }).where(eq(s.repositories.id, web));
    await store.purgeNonProjects();
    for (const table of [s.mirroredIssues, s.mirroredMilestones, s.mirroredLabels, s.mirrorSync]) expect(await ctx.db.select().from(table)).toEqual([]);
  });
});

describe("issues: GitHub wins", () => {
  it("applies changes in any delivery order and ends on the newest one", async () => {
    await store.saveIssues(web, [issue(1, 5, { title: "newest" })]);
    await store.saveIssues(web, [issue(1, 3, { title: "older" })]);
    expect(await titles()).toEqual(["newest"]);
    await store.saveIssues(web, [issue(1, 7, { title: "later", labels: ["status:doing"], assignees: ["octo"], milestone: 2, state: "closed" })]);
    expect(await store.issues(web, {})).toEqual([issue(1, 7, { title: "later", labels: ["status:doing"], assignees: ["octo"], milestone: 2, state: "closed" })]);
  });
  it("takes a duplicate (same time) again, and the same issue twice in one list once", async () => {
    await store.saveIssues(web, [issue(1, 5, { title: "a" })]);
    await store.saveIssues(web, [issue(1, 5, { title: "a" })]);
    await store.saveIssues(web, [issue(2, 1, { title: "old" }), issue(2, 2, { title: "new" })]);
    expect((await store.issues(web, {})).map((i) => i.title)).toEqual(["a", "new"]);
  });
  it("keeps a removed issue removed, whatever arrives late about it", async () => {
    await store.saveIssues(web, [issue(1, 5)]);
    await store.removeIssue(web, 1, at(5));
    await store.saveIssues(web, [issue(1, 4)]);
    await store.saveIssues(web, [issue(1, 9)]);
    expect(await titles()).toEqual([]);
    // Removal first, then the creation it outran.
    await store.removeIssue(web, 2, at(3));
    await store.saveIssues(web, [issue(2, 1)]);
    expect(await titles()).toEqual([]);
    const [row] = await ctx.db.select().from(s.mirroredIssues).where(eq(s.mirroredIssues.number, 1));
    expect(row.updatedAt.toISOString()).toBe(at(5));
  });
  it("on a full list, removes what GitHub no longer lists unless it changed since the list was asked for", async () => {
    await store.saveIssues(web, [issue(1, 1), issue(2, 1), issue(3, 20)]);
    await store.saveIssues(web, [issue(1, 2)], new Date(at(10)));
    expect(await titles()).toEqual(["#3", "#1"]);
    await store.saveIssues(web, [], new Date(at(30)));
    expect(await titles()).toEqual([]);
  });
  it("filters by every label asked for and by milestone, newest change first", async () => {
    await store.saveIssues(web, [
      issue(1, 1, { labels: ["status:todo", "bug"], milestone: 1 }),
      issue(2, 2, { labels: ["status:todo"] }),
      issue(3, 3, { labels: ["status:doing"], milestone: 1 }),
    ]);
    const numbers = async (filter: Parameters<typeof store.issues>[1]) => (await store.issues(web, filter)).map((i) => i.number);
    expect(await numbers({})).toEqual([3, 2, 1]);
    expect(await numbers({ labels: ["status:todo"] })).toEqual([2, 1]);
    expect(await numbers({ labels: ["status:todo", "bug"] })).toEqual([1]);
    expect(await numbers({ labels: [] })).toEqual([3, 2, 1]);
    expect(await numbers({ milestone: 1 })).toEqual([3, 1]);
    expect(await numbers({ milestone: null })).toEqual([2]);
  });
  it("stores issue text as it came, markup included", async () => {
    await store.saveIssues(web, [issue(1, 1, { title: "<img src=x onerror=alert(1)>" })]);
    expect(await titles()).toEqual(["<img src=x onerror=alert(1)>"]);
  });
});

describe("milestones", () => {
  it("follow the same newest-wins and tombstone rules, and take a removed milestone off its issues", async () => {
    await store.saveMilestones(web, [milestone(1, 5, { title: "new", dueOn: "2026-04-01T00:00:00.000Z" })]);
    await store.saveMilestones(web, [milestone(1, 4, { title: "old" })]);
    expect((await store.milestones(web)).map((m) => [m.title, m.dueOn])).toEqual([["new", "2026-04-01T00:00:00.000Z"]]);
    await store.saveIssues(web, [issue(1, 1, { milestone: 1 })]);
    await store.removeMilestone(web, 1, at(5));
    await store.saveMilestones(web, [milestone(1, 9)]);
    expect(await store.milestones(web)).toEqual([]);
    expect((await store.issues(web, {}))[0].milestone).toBeNull();
  });
  it("count open and closed mirrored issues, removed ones left out, and sort by due date with undated last", async () => {
    await store.saveMilestones(web, [milestone(1, 1), milestone(2, 1, { dueOn: "2026-05-01T00:00:00.000Z" }), milestone(3, 1, { dueOn: "2026-04-01T00:00:00.000Z" })]);
    await store.saveIssues(web, [issue(1, 1, { milestone: 2 }), issue(2, 1, { milestone: 2, state: "closed" }), issue(3, 1, { milestone: 2 })]);
    await store.removeIssue(web, 3, at(2));
    expect((await store.milestones(web)).map((m) => [m.number, m.openIssues, m.closedIssues])).toEqual([
      [3, 0, 0],
      [2, 1, 1],
      [1, 0, 0],
    ]);
  });
  it("on a full list, removes what GitHub no longer lists", async () => {
    await store.saveMilestones(web, [milestone(1, 1), milestone(2, 1)]);
    await store.saveMilestones(web, [milestone(2, 1)], new Date(at(10)));
    expect((await store.milestones(web)).map((m) => m.number)).toEqual([2]);
    await store.saveMilestones(web, [], new Date(at(10)));
    expect(await store.milestones(web)).toEqual([]);
  });
});

describe("labels", () => {
  const label = (name: string, color = "ededed") => ({ name, color, description: null });

  it("are replaced by a full list, sorted by name", async () => {
    await store.replaceLabels(web, [label("b"), label("a"), label("a", "000000")]);
    expect(await store.labels(web)).toEqual([label("a", "000000"), label("b")]);
    await store.replaceLabels(web, [label("c")]);
    expect(await store.labels(web)).toEqual([label("c")]);
    await store.replaceLabels(web, []);
    expect(await store.labels(web)).toEqual([]);
  });
  it("follow a rename onto the issues that carry them", async () => {
    await store.saveLabel(web, label("status:wip"), null);
    await store.saveIssues(web, [issue(1, 1, { labels: ["status:wip", "bug"] }), issue(2, 1, { labels: ["bug"] })]);
    await store.saveLabel(web, label("status:doing", "fbca04"), "status:wip");
    expect(await store.labels(web)).toEqual([label("status:doing", "fbca04")]);
    expect((await store.issues(web, {})).map((i) => i.labels)).toEqual([["bug"], ["status:doing", "bug"]]);
    await store.saveLabel(web, label("status:doing", "000000"), "status:doing");
    expect(await store.labels(web)).toEqual([label("status:doing", "000000")]);
  });
  it("are taken off their issues when deleted", async () => {
    await store.saveLabel(web, label("bug"), null);
    await store.saveIssues(web, [issue(1, 1, { labels: ["bug", "status:todo"] })]);
    await store.removeLabel(web, "bug");
    expect(await store.labels(web)).toEqual([]);
    expect((await store.issues(web, {}))[0].labels).toEqual(["status:todo"]);
  });
});

describe("etags", () => {
  it("are empty until saved, then updated in place", async () => {
    expect(await store.etags(web)).toEqual({ issues: null, milestones: null, labels: null });
    await store.saveEtags(web, { issues: "i1", milestones: "m1", labels: null }, new Date(at(0)));
    await store.saveEtags(web, { issues: "i2", milestones: "m1", labels: "l1" }, new Date(at(1)));
    expect(await store.etags(web)).toEqual({ issues: "i2", milestones: "m1", labels: "l1" });
  });
});
