import { z } from "zod";
import type { Issue, Label, Milestone } from "@/features/repos/domain/write";

/**
 * The hub keeps a local copy of each project's issues, milestones and labels; GitHub stays the source of truth.
 * Everything in it is source data: untrusted, rendered as text, never interpreted.
 */
export type MirrorIssue = Omit<Issue, "body" | "url">;
export type MirrorMilestone = Omit<Milestone, "url">;
export type MirrorLabel = Label;

/** What one webhook delivery changes. `repo` is the repository's GitHub id, stable across renames. */
export type MirrorChange =
  | { repo: number; kind: "issue"; issue: MirrorIssue }
  /** Deleted, or transferred away. `updatedAt`: the last known change, so an older delivery cannot bring it back. */
  | { repo: number; kind: "issue_removed"; number: number; updatedAt: string }
  | { repo: number; kind: "milestone"; milestone: MirrorMilestone }
  | { repo: number; kind: "milestone_removed"; number: number; updatedAt: string }
  /** `previousName`: the label was renamed from it. */
  | { repo: number; kind: "label"; label: MirrorLabel; previousName: string | null }
  | { repo: number; kind: "label_removed"; name: string };

/** Webhook events that feed the mirror. */
export const MIRROR_EVENTS = ["issues", "milestone", "label"] as const;
export const isMirrorEvent = (event: string) => (MIRROR_EVENTS as readonly string[]).includes(event);

const Repository = z.object({ id: z.number().int() });
const IssuePayload = z.object({
  number: z.number().int(),
  title: z.string(),
  state: z.enum(["open", "closed"]),
  labels: z.array(z.object({ name: z.string() })),
  assignees: z.array(z.object({ login: z.string() })),
  milestone: z.object({ number: z.number().int() }).nullable(),
  updated_at: z.string(),
});
const MilestonePayload = z.object({
  number: z.number().int(),
  title: z.string(),
  description: z.string().nullable(),
  state: z.enum(["open", "closed"]),
  due_on: z.string().nullable(),
  updated_at: z.string(),
});
const LabelPayload = z.object({ name: z.string(), color: z.string(), description: z.string().nullable() });

const Issues = z.object({
  action: z.string(),
  repository: Repository,
  issue: IssuePayload,
  changes: z.object({ new_issue: IssuePayload, new_repository: Repository }).partial().optional(),
});
const Milestones = z.object({ action: z.string(), repository: Repository, milestone: MilestonePayload });
const Labels = z.object({
  action: z.string(),
  repository: Repository,
  label: LabelPayload,
  changes: z.object({ name: z.object({ from: z.string() }) }).partial().optional(),
});

const toIssue = (i: z.infer<typeof IssuePayload>): MirrorIssue => ({
  number: i.number,
  title: i.title,
  state: i.state,
  labels: i.labels.map((l) => l.name),
  assignees: i.assignees.map((a) => a.login),
  milestone: i.milestone?.number ?? null,
  updatedAt: i.updated_at,
});

/** The changes a signed delivery carries. A payload of another shape changes nothing: the next poll catches up. */
export function mirrorChanges(event: string, payload: unknown): MirrorChange[] {
  switch (event) {
    case "issues": {
      const found = Issues.safeParse(payload);
      if (!found.success) return [];
      const { action, repository, issue, changes } = found.data;
      if (action !== "deleted" && action !== "transferred") return [{ repo: repository.id, kind: "issue", issue: toIssue(issue) }];
      const removed: MirrorChange = { repo: repository.id, kind: "issue_removed", number: issue.number, updatedAt: issue.updated_at };
      // A transfer lands the issue, under a new number, in the new repository: mirror it there too if it is a project.
      const [newIssue, newRepository] = [changes?.new_issue, changes?.new_repository];
      return newIssue && newRepository ? [removed, { repo: newRepository.id, kind: "issue", issue: toIssue(newIssue) }] : [removed];
    }
    case "milestone": {
      const found = Milestones.safeParse(payload);
      if (!found.success) return [];
      const { action, repository, milestone: m } = found.data;
      if (action === "deleted") return [{ repo: repository.id, kind: "milestone_removed", number: m.number, updatedAt: m.updated_at }];
      return [
        {
          repo: repository.id,
          kind: "milestone",
          milestone: { number: m.number, title: m.title, description: m.description, state: m.state, dueOn: m.due_on, updatedAt: m.updated_at },
        },
      ];
    }
    case "label": {
      const found = Labels.safeParse(payload);
      if (!found.success) return [];
      const { action, repository, label, changes } = found.data;
      if (action === "deleted") return [{ repo: repository.id, kind: "label_removed", name: label.name }];
      return [{ repo: repository.id, kind: "label", label, previousName: changes?.name?.from ?? null }];
    }
    default:
      return [];
  }
}

/**
 * One item per key, the most recent one kept. A list paged by update time can show an item twice when it changes
 * while it is being read, and one database statement cannot write the same row twice.
 */
export function latestByKey<T extends object>(items: readonly T[], key: (item: T) => string | number): T[] {
  // Items without `updatedAt` (labels) parse as NaN, which is never older: the last one wins.
  const time = (item: T) => Date.parse(String(Reflect.get(item, "updatedAt")));
  const kept = new Map<string | number, T>();
  for (const item of items) {
    const seen = kept.get(key(item));
    if (!seen || !(time(item) < time(seen))) kept.set(key(item), item);
  }
  return [...kept.values()];
}
