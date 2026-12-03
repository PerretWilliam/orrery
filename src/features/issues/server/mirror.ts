import type { GitProviderInterface, RepoRef } from "@/features/repos/domain/git-provider";
import { log } from "@/lib/logger";
import { mirrorChanges, type MirrorChange, type MirrorIssue, type MirrorLabel, type MirrorMilestone } from "../domain/mirror";
import type { IssueFilter, MilestoneWithCounts, MirrorStore } from "./store";

type Deps = { store: MirrorStore; git: Pick<GitProviderInterface, "listTracker">; now: () => Date };

/**
 * The local copy of each project's issues, milestones and labels. Webhooks keep it current; without them, each
 * discovery run polls the three lists with their ETags. GitHub always wins (see `MirrorStore`), and nothing here ever
 * writes to GitHub: the mirror only follows.
 */
export function createIssueMirror({ store, git, now }: Deps) {
  async function apply(change: MirrorChange): Promise<void> {
    const id = await store.projectId(change.repo);
    if (id === null) return; // not a project: nothing is kept for it
    switch (change.kind) {
      case "issue":
        return store.saveIssues(id, [change.issue]);
      case "issue_removed":
        return store.removeIssue(id, change.number, change.updatedAt);
      case "milestone":
        return store.saveMilestones(id, [change.milestone]);
      case "milestone_removed":
        return store.removeMilestone(id, change.number, change.updatedAt);
      case "label":
        return store.saveLabel(id, change.label, change.previousName);
      case "label_removed":
        return store.removeLabel(id, change.name);
    }
  }

  async function syncOne(repo: RepoRef): Promise<void> {
    const id = await store.projectId(repo);
    if (id === null) return;
    const before = await store.etags(id);
    const startedAt = now();
    // Sequential on purpose: three requests per project, mostly 304s that do not count against the rate limit.
    const issues = await git.listTracker(repo, "issues", before.issues ?? undefined);
    const milestones = await git.listTracker(repo, "milestones", before.milestones ?? undefined);
    const labels = await git.listTracker(repo, "labels", before.labels ?? undefined);
    if (issues.kind === "found") await store.saveIssues(id, issues.items, startedAt);
    if (milestones.kind === "found") await store.saveMilestones(id, milestones.items, startedAt);
    if (labels.kind === "found") await store.replaceLabels(id, labels.items);
    const etag = (listed: typeof issues | typeof milestones | typeof labels, kept: string | null) => (listed.kind === "found" ? listed.etag : kept);
    await store.saveEtags(id, { issues: etag(issues, before.issues), milestones: etag(milestones, before.milestones), labels: etag(labels, before.labels) }, now());
  }

  return {
    /** A signed webhook delivery. Idempotent: a replay or an out-of-order delivery leaves GitHub's latest state. */
    async applyEvent(event: string, payload: unknown): Promise<void> {
      for (const change of mirrorChanges(event, payload)) await apply(change);
    },

    /**
     * What a write made through the hub returned, shown at once (optimistic). It is GitHub's answer, so it obeys the
     * same rule as a webhook; the webhook that follows reconciles. Never called in reaction to a webhook.
     */
    async applyIssue(repo: RepoRef, issue: MirrorIssue): Promise<void> {
      const id = await store.projectId(repo);
      if (id !== null) await store.saveIssues(id, [issue]);
    },
    async applyMilestone(repo: RepoRef, milestone: MirrorMilestone): Promise<void> {
      const id = await store.projectId(repo);
      if (id !== null) await store.saveMilestones(id, [milestone]);
    },
    async applyLabel(repo: RepoRef, label: MirrorLabel): Promise<void> {
      const id = await store.projectId(repo);
      if (id !== null) await store.saveLabel(id, label, null);
    },

    /**
     * Polls one project, or every project after dropping the mirror of repositories that are no longer projects.
     * One failing project is logged and does not stop the others.
     */
    async sync(target: RepoRef | "all"): Promise<void> {
      if (target !== "all") return syncOne(target);
      await store.purgeNonProjects();
      for (const repo of await store.projects()) {
        try {
          await syncOne(repo);
        } catch (error) {
          log("warn", "issue mirror sync failed", { repo: `${repo.owner}/${repo.name}`, error: error instanceof Error ? error.message : "unknown error" });
        }
      }
    },

    // Reads for the Kanban, the milestone agenda and the next cards. The caller checks the person may view the project.
    // A repository that is not a project reads as empty.
    async issues(repo: RepoRef, filter: IssueFilter = {}): Promise<MirrorIssue[]> {
      const id = await store.projectId(repo);
      return id === null ? [] : store.issues(id, filter);
    },
    async milestones(repo: RepoRef): Promise<MilestoneWithCounts[]> {
      const id = await store.projectId(repo);
      return id === null ? [] : store.milestones(id);
    },
    async labels(repo: RepoRef): Promise<MirrorLabel[]> {
      const id = await store.projectId(repo);
      return id === null ? [] : store.labels(id);
    },
  };
}

export type IssueMirror = ReturnType<typeof createIssueMirror>;
