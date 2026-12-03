import { apiError } from "@/features/api/domain/errors";
import type { GitProviderInterface, InstallationSummary, RepoRef } from "../domain/git-provider";
import { appSettingsUrl, installationSettingsUrl, missingWrites, writeState, type WritePermission, type WriteState } from "../domain/write-access";
import type { RepoStore } from "./store";

export const INSTALLATIONS_TTL_MS = 60_000;

type Deps = { git: Pick<GitProviderInterface, "getApp" | "listInstallations">; store: Pick<RepoStore, "find">; now?: () => number };

export type WriteStatus = {
  app: { missing: WritePermission[]; settingsUrl: string };
  installations: { id: number; accountLogin: string; state: WriteState; settingsUrl: string }[];
};

/**
 * May the hub write to a repository through the GitHub App? Every failure is a no: a write is never offered, or
 * attempted, on a guess. The installation list is kept a minute, since every page that offers a write asks.
 */
export function createWriteAccess({ git, store, now = Date.now }: Deps) {
  // ponytail: one shared minute-long cache; a freshly accepted permission shows up within that minute.
  let cached: { at: number; list: Promise<InstallationSummary[]> } | undefined;
  const installations = () => {
    if (!cached || now() - cached.at >= INSTALLATIONS_TTL_MS) {
      const list = git.listInstallations();
      cached = { at: now(), list };
      list.catch(() => (cached = undefined));
    }
    return cached.list;
  };

  async function canWrite(repo: RepoRef): Promise<boolean> {
    try {
      const found = await store.find(repo);
      if (!found) return false;
      const installation = (await installations()).find((i) => i.id === found.summary.installationId);
      return installation !== undefined && !installation.suspended && missingWrites(installation.permissions).length === 0;
    } catch {
      return false;
    }
  }

  return {
    /** Does the installation of this repository grant the writes? Use it before offering any write in the UI. */
    canWrite,

    /** `null` when the repository may be written to, otherwise the structured `write_permission_missing` answer. */
    async requireWrite(repo: RepoRef): Promise<Response | null> {
      return (await canWrite(repo)) ? null : apiError("write_permission_missing");
    },

    /** The App's and every installation's state, for the admin page. `null` when GitHub cannot be asked. */
    async status(): Promise<WriteStatus | null> {
      try {
        const [app, list] = await Promise.all([git.getApp(), git.listInstallations()]);
        return {
          app: { missing: missingWrites(app.permissions), settingsUrl: appSettingsUrl(app) },
          installations: list.map((i) => ({ id: i.id, accountLogin: i.accountLogin, state: writeState(app.permissions, i), settingsUrl: installationSettingsUrl(i) })),
        };
      } catch {
        return null;
      }
    },
  };
}
export type WriteAccess = ReturnType<typeof createWriteAccess>;
