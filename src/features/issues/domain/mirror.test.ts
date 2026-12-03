import { describe, expect, it } from "vitest";
import { isMirrorEvent, latestByKey, mirrorChanges } from "./mirror";

const repository = { id: 11, name: "web", owner: { login: "acme" } };
const issue = {
  number: 4,
  title: "<script>alert(1)</script>",
  state: "open",
  labels: [{ name: "status:todo" }, { name: "bug" }],
  assignees: [{ login: "octo" }],
  milestone: { number: 2 },
  updated_at: "2026-03-01T10:00:00Z",
};
const mirrored = { number: 4, title: "<script>alert(1)</script>", state: "open", labels: ["status:todo", "bug"], assignees: ["octo"], milestone: 2, updatedAt: "2026-03-01T10:00:00Z" };
const milestone = { number: 2, title: "v2", description: null, state: "open", due_on: "2026-04-01T07:00:00Z", updated_at: "2026-03-01T09:00:00Z", open_issues: 3 };
const label = { name: "status:doing", color: "fbca04", description: null };

describe("isMirrorEvent", () => {
  it("is the issue, milestone and label events only", () => {
    expect(["issues", "milestone", "label"].every(isMirrorEvent)).toBe(true);
    expect(isMirrorEvent("issue_comment")).toBe(false);
  });
});

describe("issues", () => {
  it("mirrors the issue as GitHub sent it, text kept as is, for every action that does not remove it", () => {
    for (const action of ["opened", "edited", "labeled", "closed", "milestoned"])
      expect(mirrorChanges("issues", { action, repository, issue })).toEqual([{ repo: 11, kind: "issue", issue: mirrored }]);
    expect(mirrorChanges("issues", { action: "demilestoned", repository, issue: { ...issue, milestone: null } })[0]).toMatchObject({ issue: { milestone: null } });
  });
  it("removes a deleted issue, keeping its last change time", () => {
    expect(mirrorChanges("issues", { action: "deleted", repository, issue })).toEqual([{ repo: 11, kind: "issue_removed", number: 4, updatedAt: "2026-03-01T10:00:00Z" }]);
  });
  it("moves a transferred issue: removed here, added under its new number in the new repository", () => {
    const changes = { new_issue: { ...issue, number: 90 }, new_repository: { id: 12 } };
    expect(mirrorChanges("issues", { action: "transferred", repository, issue, changes })).toEqual([
      { repo: 11, kind: "issue_removed", number: 4, updatedAt: "2026-03-01T10:00:00Z" },
      { repo: 12, kind: "issue", issue: { ...mirrored, number: 90 } },
    ]);
    expect(mirrorChanges("issues", { action: "transferred", repository, issue, changes: { new_repository: { id: 12 } } })).toHaveLength(1);
    expect(mirrorChanges("issues", { action: "transferred", repository, issue })).toHaveLength(1);
  });
  it("changes nothing for a payload of another shape", () => {
    expect(mirrorChanges("issues", { action: "opened", repository })).toEqual([]);
    expect(mirrorChanges("issues", { action: "opened", repository, issue: { ...issue, state: "weird" } })).toEqual([]);
  });
});

describe("milestones", () => {
  it("mirrors a created, edited, closed or opened milestone", () => {
    expect(mirrorChanges("milestone", { action: "closed", repository, milestone })).toEqual([
      { repo: 11, kind: "milestone", milestone: { number: 2, title: "v2", description: null, state: "open", dueOn: "2026-04-01T07:00:00Z", updatedAt: "2026-03-01T09:00:00Z" } },
    ]);
  });
  it("removes a deleted milestone", () => {
    expect(mirrorChanges("milestone", { action: "deleted", repository, milestone })).toEqual([{ repo: 11, kind: "milestone_removed", number: 2, updatedAt: "2026-03-01T09:00:00Z" }]);
  });
  it("changes nothing for a payload of another shape", () => {
    expect(mirrorChanges("milestone", { action: "created", repository, milestone: {} })).toEqual([]);
  });
});

describe("labels", () => {
  it("mirrors a created or edited label, with the name it had before a rename", () => {
    expect(mirrorChanges("label", { action: "created", repository, label })).toEqual([{ repo: 11, kind: "label", label, previousName: null }]);
    expect(mirrorChanges("label", { action: "edited", repository, label, changes: { color: { from: "000000" } } })[0]).toMatchObject({ previousName: null });
    expect(mirrorChanges("label", { action: "edited", repository, label, changes: { name: { from: "status:wip" } } })[0]).toMatchObject({ previousName: "status:wip" });
  });
  it("removes a deleted label", () => {
    expect(mirrorChanges("label", { action: "deleted", repository, label })).toEqual([{ repo: 11, kind: "label_removed", name: "status:doing" }]);
  });
  it("changes nothing for a payload of another shape", () => {
    expect(mirrorChanges("label", { action: "created", label })).toEqual([]);
  });
});

it("ignores any other event", () => {
  expect(mirrorChanges("push", { repository })).toEqual([]);
});

describe("latestByKey", () => {
  it("keeps one item per key, the most recent one, and the last one when they carry no time", () => {
    const a = { n: 1, updatedAt: "2026-03-01T10:00:00Z" };
    const b = { n: 1, updatedAt: "2026-03-01T09:00:00Z" };
    const c = { n: 1, updatedAt: "2026-03-01T11:00:00Z" };
    expect(latestByKey([a, b, { n: 2, updatedAt: a.updatedAt }], (i) => i.n)).toEqual([a, { n: 2, updatedAt: a.updatedAt }]);
    expect(latestByKey([a, c], (i) => i.n)).toEqual([c]);
    expect(latestByKey([{ name: "x", v: 1 }, { name: "x", v: 2 }], (i) => i.name)).toEqual([{ name: "x", v: 2 }]);
  });
});
