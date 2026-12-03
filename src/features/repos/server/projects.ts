import type { ConfigIssue } from "@/features/config/domain/errors";
import { Config } from "@/features/config/domain/schema-v2";
import type { RepoRef } from "../domain/git-provider";

/** A repository as the shell needs it. `config` is as stored (jsonb): it is checked again before use. */
export type ProjectRow = {
  id: string;
  owner: string;
  name: string;
  isPrivate: boolean;
  archived: boolean;
  config: unknown;
  issues: ConfigIssue[] | null;
};

export type ProjectStore = {
  /** Repositories that have a config file (valid or not). */
  listConfigured(): Promise<ProjectRow[]>;
  view(repo: RepoRef): Promise<ProjectRow | null>;
};

export type Project = {
  id: string;
  owner: string;
  name: string;
  isPrivate: boolean;
  archived: boolean;
  title: string;
  color: string | null;
  /** The last valid config; `null` when the file has never been valid. */
  config: Config | null;
  issues: ConfigIssue[];
};

function toProject(row: ProjectRow): Project {
  const parsed = Config.safeParse(row.config);
  const config = parsed.success ? parsed.data : null;
  return {
    id: row.id,
    owner: row.owner,
    name: row.name,
    isPrivate: row.isPrivate,
    archived: row.archived,
    title: config?.project.name ?? row.name,
    color: config?.project.color ?? null,
    config,
    issues: row.issues ?? [],
  };
}

/** A project in the user's list, with whether they may open its settings. */
export type ListedProject = Project & { canManage: boolean };

export type ProjectsDeps = {
  store: ProjectStore;
  /** The access policy: GitHub's permission, narrowed by the admin's rules. Fails closed. */
  canView: (repo: RepoRef, login: string) => Promise<boolean>;
  canManage: (repo: RepoRef, login: string) => Promise<boolean>;
};

export function createProjects({ store, canView, canManage }: ProjectsDeps) {
  return {
    /** The projects this user may see, by title. */
    async visibleTo(login: string): Promise<ListedProject[]> {
      const rows = await store.listConfigured();
      const visible = await Promise.all(rows.map(async (row) => ((await canView(row, login)) ? [{ ...toProject(row), canManage: await canManage(row, login) }] : [])));
      return visible.flat().sort((a, b) => a.title.localeCompare(b.title));
    },
    /** One project, or `null` when it does not exist or the user may not see it: the two look the same. */
    async open(repo: RepoRef, login: string): Promise<Project | null> {
      const row = await store.view(repo);
      return row && (await canView(row, login)) ? toProject(row) : null;
    },
  };
}
export type Projects = ReturnType<typeof createProjects>;
