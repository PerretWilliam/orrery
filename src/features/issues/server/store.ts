import type { RepoRef } from "@/features/repos/domain/git-provider";
import type { MirrorIssue, MirrorLabel, MirrorMilestone } from "../domain/mirror";

export type MirrorEtags = { issues: string | null; milestones: string | null; labels: string | null };
export type IssueFilter = { labels?: readonly string[]; milestone?: number | null };
/** A milestone with its counters, counted on the mirrored issues so they follow every issue webhook. */
export type MilestoneWithCounts = MirrorMilestone & { openIssues: number; closedIssues: number };

/**
 * What the mirror needs from the database. The Drizzle implementation is tested against Postgres.
 * GitHub always wins: an issue or milestone is only overwritten by a version at least as recent (`updatedAt`), and a
 * removed one stays a tombstone that nothing older can bring back.
 */
export type MirrorStore = {
  /** Internal id of the project (a repository with a config) for a GitHub id or a name; `null` when it is not one. */
  projectId(repo: number | RepoRef): Promise<string | null>;
  projects(): Promise<RepoRef[]>;
  /** Drops the mirror of every repository that is no longer a project (removed from the App, or its config gone). */
  purgeNonProjects(): Promise<void>;
  /** With `missingBefore` (a full list): every other issue not changed since then is removed. */
  saveIssues(projectId: string, issues: readonly MirrorIssue[], missingBefore?: Date): Promise<void>;
  removeIssue(projectId: string, number: number, updatedAt: string): Promise<void>;
  saveMilestones(projectId: string, milestones: readonly MirrorMilestone[], missingBefore?: Date): Promise<void>;
  /** Also takes the milestone off its issues, as GitHub does. */
  removeMilestone(projectId: string, number: number, updatedAt: string): Promise<void>;
  /** The full list: every other label is dropped. */
  replaceLabels(projectId: string, labels: readonly MirrorLabel[]): Promise<void>;
  /** With `previousName`, a rename: the issues carrying the old name get the new one. */
  saveLabel(projectId: string, label: MirrorLabel, previousName: string | null): Promise<void>;
  /** Also takes the label off its issues, as GitHub does. */
  removeLabel(projectId: string, name: string): Promise<void>;
  etags(projectId: string): Promise<MirrorEtags>;
  saveEtags(projectId: string, etags: MirrorEtags, now: Date): Promise<void>;
  /** Issues carrying every label of `labels`, in the milestone given (`null`: none), most recently changed first. */
  issues(projectId: string, filter: IssueFilter): Promise<MirrorIssue[]>;
  /** Milestones by due date, those without one last. */
  milestones(projectId: string): Promise<MilestoneWithCounts[]>;
  labels(projectId: string): Promise<MirrorLabel[]>;
};
