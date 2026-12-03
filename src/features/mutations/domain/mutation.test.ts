// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { GitProviderInterface } from "@/features/repos/domain/git-provider";
import { UserToken } from "@/features/repos/domain/write";
import { BODY_MAX_BYTES, TITLE_MAX, updateIssue } from "./mutation";

const valid = { owner: "acme", name: "web.site_2", number: 3, expectedUpdatedAt: "2026-05-01T00:00:00Z", patch: { title: "Crash" } };
const parse = (input: unknown) => updateIssue.input.safeParse(input);
const issueOf = (input: unknown) => {
  const result = parse(input);
  return result.success ? null : { path: result.error.issues[0].path.join("."), message: result.error.issues[0].message };
};

describe("updateIssue input", () => {
  it("takes a full patch", () => {
    const patch = { title: "Crash", body: "Steps", state: "closed", labels: ["bug"], assignees: ["alice-b"], milestone: null };
    expect(parse({ ...valid, patch })).toEqual({ success: true, data: { ...valid, patch } });
    expect(parse({ ...valid, expectedUpdatedAt: "2026-05-01T02:00:00+02:00", patch: { milestone: 2 } }).success).toBe(true);
  });

  it("trims the title", () => {
    expect(parse({ ...valid, patch: { title: "  Crash  " } })).toMatchObject({ data: { patch: { title: "Crash" } } });
  });

  it("bounds the title to 256 characters", () => {
    expect(parse({ ...valid, patch: { title: "x".repeat(TITLE_MAX) } }).success).toBe(true);
    expect(issueOf({ ...valid, patch: { title: "x".repeat(TITLE_MAX + 1) } })?.path).toBe("patch.title");
    expect(issueOf({ ...valid, patch: { title: "   " } })?.path).toBe("patch.title");
  });

  it("bounds the body to 64 KB of UTF-8, not 64 K characters", () => {
    expect(TITLE_MAX).toBe(256);
    expect(BODY_MAX_BYTES).toBe(65_536);
    expect(parse({ ...valid, patch: { body: "x".repeat(BODY_MAX_BYTES) } }).success).toBe(true);
    expect(issueOf({ ...valid, patch: { body: "x".repeat(BODY_MAX_BYTES + 1) } })).toEqual({ path: "patch.body", message: "At most 65536 bytes" });
    // 3 bytes per character: well under 64 K characters, over 64 KB.
    expect(issueOf({ ...valid, patch: { body: "€".repeat(30_000) } })?.path).toBe("patch.body");
    expect(parse({ ...valid, patch: { body: "" } }).success).toBe(true);
  });

  it("refuses an empty patch", () => {
    expect(issueOf({ ...valid, patch: {} })).toEqual({ path: "patch", message: "Change at least one field" });
  });

  it.each([
    ["an unknown field", { ...valid, extra: 1 }, ""],
    ["an unknown patch field", { ...valid, patch: { title: "x", locked: true } }, "patch"],
    ["a bad owner", { ...valid, owner: "acme/web" }, "owner"],
    ["a too long owner", { ...valid, owner: "a".repeat(40) }, "owner"],
    ["a bad repository name", { ...valid, name: "web site" }, "name"],
    ["an empty repository name", { ...valid, name: "" }, "name"],
    ["a too long repository name", { ...valid, name: "a".repeat(101) }, "name"],
    ["a number that is not an integer", { ...valid, number: 1.5 }, "number"],
    ["a zero number", { ...valid, number: 0 }, "number"],
    ["a too large number", { ...valid, number: 2_147_483_648 }, "number"],
    ["a date that is not ISO", { ...valid, expectedUpdatedAt: "yesterday" }, "expectedUpdatedAt"],
    ["an unknown state", { ...valid, patch: { state: "merged" } }, "patch.state"],
    ["too many labels", { ...valid, patch: { labels: Array.from({ length: 101 }, (_, i) => `l${i}`) } }, "patch.labels"],
    ["an empty label", { ...valid, patch: { labels: [""] } }, "patch.labels.0"],
    ["a too long label", { ...valid, patch: { labels: ["l".repeat(51)] } }, "patch.labels.0"],
    ["too many assignees", { ...valid, patch: { assignees: Array.from({ length: 11 }, (_, i) => `u${i}`) } }, "patch.assignees"],
    ["a bad assignee", { ...valid, patch: { assignees: ["not a login"] } }, "patch.assignees.0"],
    ["a bad milestone", { ...valid, patch: { milestone: -1 } }, "patch.milestone"],
  ])("refuses %s", (_, input, path) => {
    expect(issueOf(input)?.path).toBe(path);
  });

  it("accepts the largest bounds", () => {
    const patch = { labels: Array.from({ length: 100 }, () => "l".repeat(50)), assignees: Array.from({ length: 10 }, () => "a".repeat(39)) };
    expect(parse({ ...valid, owner: "a".repeat(39), name: "n".repeat(100), number: 2_147_483_647, patch }).success).toBe(true);
  });
});

describe("updateIssue", () => {
  it("is recorded as issue.update, on the repository and the issue's number", () => {
    expect(updateIssue.action).toBe("issue.update");
    expect(updateIssue.target(valid)).toEqual({ repo: { owner: "acme", name: "web.site_2" }, number: 3 });
  });

  it("edits the issue with the person's token and the date they read it at", async () => {
    const git = { updateIssue: vi.fn(async () => "updated") } as unknown as GitProviderInterface;
    const actor = UserToken.from("ghu_alice");
    expect(await updateIssue.apply(git, actor, valid)).toBe("updated");
    expect(git.updateIssue).toHaveBeenCalledWith(actor, { owner: "acme", name: "web.site_2" }, 3, "2026-05-01T00:00:00Z", { title: "Crash" });
  });
});
