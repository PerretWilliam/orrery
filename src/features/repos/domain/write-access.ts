import type { AppSummary, InstallationSummary, PermissionLevels } from "./git-provider";

/** What the V2 writes (issues, labels, milestones, pull request comments) need from the App and every installation. */
export const WRITE_PERMISSIONS = ["issues", "pull_requests"] as const;
export type WritePermission = (typeof WRITE_PERMISSIONS)[number];

const WRITES = new Set(["write", "admin"]);

/** The write permissions not granted. An absent or unknown level counts as missing. */
export const missingWrites = (granted: PermissionLevels | undefined): WritePermission[] =>
  WRITE_PERMISSIONS.filter((name) => !WRITES.has(granted?.[name] ?? ""));

/**
 * `ready`: the installation may write. `pending`: the App asks for the permission but the installation's owner has
 * not accepted it yet. `missing`: the App itself does not ask for it (or the installation is suspended).
 */
export type WriteState = "ready" | "pending" | "missing";

export function writeState(app: PermissionLevels, installation: InstallationSummary): WriteState {
  if (installation.suspended) return "missing";
  if (missingWrites(installation.permissions).length === 0) return "ready";
  return missingWrites(app).length === 0 ? "pending" : "missing";
}

const enc = encodeURIComponent;
const isOrg = (type: string) => type === "Organization";

/** Where the App's owner changes its permissions (and webhook events). */
export const appSettingsUrl = (app: Pick<AppSummary, "slug" | "ownerLogin" | "ownerType">) =>
  isOrg(app.ownerType)
    ? `https://github.com/organizations/${enc(app.ownerLogin)}/settings/apps/${enc(app.slug)}/permissions`
    : `https://github.com/settings/apps/${enc(app.slug)}/permissions`;

/** Where an installation's owner reviews and accepts the App's new permissions. */
export const installationSettingsUrl = (installation: Pick<InstallationSummary, "id" | "accountLogin" | "accountType">) =>
  isOrg(installation.accountType)
    ? `https://github.com/organizations/${enc(installation.accountLogin)}/settings/installations/${installation.id}`
    : `https://github.com/settings/installations/${installation.id}`;
