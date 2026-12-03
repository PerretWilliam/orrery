import type { ActivityRequest, ActivityResult } from "./activity";
import type { Comment, Issue, IssuePatch, Label, Milestone, MilestonePatch, NewIssue, NewMilestone, UserToken } from "./write";

/**
 * Provider-agnostic access to a Git host. GitHub is the only implementation in V1
 * (Octokit adapter lives in features/repos/server); GitLab arrives in V3.
 * Reads act as the App; writes act as the person (see ./write), and fail with a `WriteError`.
 */
export type RepoRef = { owner: string; name: string };

export type RepoPermission = "none" | "read" | "triage" | "write" | "maintain" | "admin";

export type RepoSummary = RepoRef & {
  githubId: number;
  installationId: number;
  defaultBranch: string;
  isPrivate: boolean;
  archived: boolean;
};

/** GitHub permission levels by name (`issues: "write"`), as GitHub reports them. */
export type PermissionLevels = Readonly<Record<string, string>>;

/**
 * An account (organization or user) where the GitHub App is installed. `permissions`: what its owner has accepted,
 * which lags behind the App's own until they accept an upgrade.
 */
export type InstallationSummary = { id: number; accountLogin: string; accountType: string; suspended: boolean; permissions?: PermissionLevels };

/** The GitHub App itself: who owns it (where its settings page lives) and the permissions it asks for. */
export type AppSummary = { slug: string; ownerLogin: string; ownerType: string; permissions: PermissionLevels };

/** `unchanged`: the ETag the caller sent still matches. `absent`: there is no such file on the default branch. */
/** Issues, milestones and labels as the App reads them, for the hub's mirror. */
export type TrackerLists = { issues: Issue; milestones: Milestone; labels: Label };
/** `unchanged`: the ETag the caller sent still matches. */
export type Listed<T> = { kind: "found"; items: T[]; etag: string } | { kind: "unchanged" };

export type FileResult = { kind: "found"; content: string; etag: string; sha: string } | { kind: "unchanged" } | { kind: "absent" };

export interface GitProviderInterface {
  /** The App's own slug, owner and requested permissions. */
  getApp(): Promise<AppSummary>;
  /** Installations of the App, suspended ones included (flagged). */
  listInstallations(): Promise<InstallationSummary[]>;
  /** Repositories of every active installation. Throws if any installation cannot be listed: a partial list is never returned. */
  listRepositories(): Promise<RepoSummary[]>;
  /** Explicit permission of a user on a repository (public-repo implicit read is NOT counted). */
  getUserPermission(repo: RepoRef, username: string): Promise<RepoPermission>;
  /** Is `login` a member of an account (organization or user) where the GitHub App is installed? The default sign-in rule. */
  isInstallationMember(login: string): Promise<boolean>;
  /** Is `login` a member of the organization? */
  isOrgMember(org: string, login: string): Promise<boolean>;
  /** Is `login` a member of the team `org/teamSlug`? */
  isTeamMember(org: string, teamSlug: string, login: string): Promise<boolean>;
  /** File at the root of the default branch. With `etag`, an unchanged file is reported as such instead of being sent again. */
  getFile(repo: RepoRef, path: string, etag?: string): Promise<FileResult>;
  /** Issues, pull requests, workflow runs or releases of a repository, newest change first. With `etag`, an unchanged list is reported as such. Throws when the host cannot answer. */
  getActivity(repo: RepoRef, request: ActivityRequest, etag?: string): Promise<ActivityResult>;
  /** Every issue (open and closed, pull requests left out), milestone or label of a repository, as the App. With `etag`, an unchanged list is reported as such. Throws when the host cannot answer. */
  listTracker<K extends keyof TrackerLists>(repo: RepoRef, kind: K, etag?: string): Promise<Listed<TrackerLists[K]>>;

  // Writes: `actor` is the user-to-server token of the person acting, never the App. An update sends the `updated_at`
  // the caller read and is refused with `write_conflict` if the item moved since.
  createIssue(actor: UserToken, repo: RepoRef, issue: NewIssue): Promise<Issue>;
  updateIssue(actor: UserToken, repo: RepoRef, number: number, expectedUpdatedAt: string, patch: IssuePatch): Promise<Issue>;
  addComment(actor: UserToken, repo: RepoRef, issueNumber: number, body: string): Promise<Comment>;
  createMilestone(actor: UserToken, repo: RepoRef, milestone: NewMilestone): Promise<Milestone>;
  updateMilestone(actor: UserToken, repo: RepoRef, number: number, expectedUpdatedAt: string, patch: MilestonePatch): Promise<Milestone>;
  /** Labels of the repository, as the person sees them. */
  listLabels(actor: UserToken, repo: RepoRef): Promise<Label[]>;
  /** The label named `name`, created with `color` (and `description`) if missing. An existing label is left as it is. */
  ensureLabel(actor: UserToken, repo: RepoRef, label: { name: string; color: string; description?: string }): Promise<Label & { created: boolean }>;
}
