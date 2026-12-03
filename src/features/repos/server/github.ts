import { createPrivateKey, createSign, type KeyObject } from "node:crypto";
import { z } from "zod";
import { activityPath, parseActivity } from "./github-activity";
import type { ActivityResult } from "../domain/activity";
import type { AppSummary, FileResult, GitProviderInterface, InstallationSummary, Listed, RepoPermission, RepoRef, RepoSummary, TrackerLists } from "../domain/git-provider";
import { assertUnchanged, UserToken, WriteError, writeErrorFor } from "../domain/write";

export const GITHUB_API = "https://api.github.com";
export const REQUEST_TIMEOUT_MS = 10_000;
export const MAX_PAGES = 50;
const TOKEN_SKEW_MS = 60_000;
const MOVED = new Set([301, 307, 308]);
const MAX_FILE_BYTES = 1024 * 1024;

export type GitHubOptions = {
  /** The App's id and PEM private key, in clear, or `null` before the first-run setup. Asked until it answers. */
  credentials: () => Promise<{ appId: string; privateKey: string } | null>;
  fetch: typeof fetch;
  now?: () => number;
};

// A permission map GitHub leaves out or garbles reads as "none granted": never as more than it says.
const Permissions = z.record(z.string(), z.string()).catch({});
const Installation = z.object({ id: z.number().int(), account: z.object({ login: z.string().min(1), type: z.string() }), suspended_at: z.string().nullable(), permissions: Permissions });
const App = z.object({ slug: z.string().min(1), owner: z.object({ login: z.string().min(1), type: z.string().catch("User") }), permissions: Permissions });
const Repository = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  owner: z.object({ login: z.string().min(1) }),
  default_branch: z.string().min(1),
  private: z.boolean(),
  archived: z.boolean(),
});
const Token = z.object({ token: z.string().min(1), expires_at: z.string() });
const Role = z.object({ role_name: z.enum(["none", "read", "triage", "write", "maintain", "admin"]).catch("none") });
const Membership = z.object({ state: z.string() });
const File = z.object({ type: z.string(), sha: z.string(), encoding: z.string().optional(), content: z.string().optional() });
const Id = z.object({ id: z.number().int() });
const IssueRow = z.object({
  number: z.number().int(),
  title: z.string(),
  body: z.string().nullable(),
  state: z.enum(["open", "closed"]),
  labels: z.array(z.union([z.string(), z.object({ name: z.string() })])),
  assignees: z.array(z.object({ login: z.string() })),
  milestone: z.object({ number: z.number().int() }).nullable(),
  updated_at: z.string(),
  html_url: z.string(),
});
const CommentRow = z.object({ id: z.number().int(), body: z.string(), html_url: z.string(), created_at: z.string() });
const MilestoneRow = z.object({
  number: z.number().int(),
  title: z.string(),
  description: z.string().nullable(),
  state: z.enum(["open", "closed"]),
  due_on: z.string().nullable(),
  updated_at: z.string(),
  html_url: z.string(),
});
const LabelRow = z.object({ name: z.string(), color: z.string(), description: z.string().nullable() });

const toIssue = (raw: unknown) => {
  const i = IssueRow.parse(raw);
  return {
    number: i.number,
    title: i.title,
    body: i.body,
    state: i.state,
    labels: i.labels.map((l) => (typeof l === "string" ? l : l.name)),
    assignees: i.assignees.map((a) => a.login),
    milestone: i.milestone?.number ?? null,
    updatedAt: i.updated_at,
    url: i.html_url,
  };
};
const toMilestone = (raw: unknown) => {
  const m = MilestoneRow.parse(raw);
  return { number: m.number, title: m.title, description: m.description, state: m.state, dueOn: m.due_on, updatedAt: m.updated_at, url: m.html_url };
};
const toLabel = (raw: unknown) => LabelRow.parse(raw);

/** What the mirror lists, newest change first for issues so a change anywhere changes the first page and its ETag. */
const TRACKER: { [K in keyof TrackerLists]: { path: string; parse: (page: unknown) => TrackerLists[K][] } } = {
  issues: {
    path: "issues?state=all&sort=updated&direction=desc&per_page=100",
    // The issues endpoint also lists pull requests; they are not issues for the hub.
    parse: (page) => z.array(z.record(z.string(), z.unknown())).parse(page).filter((row) => !("pull_request" in row)).map(toIssue),
  },
  milestones: { path: "milestones?state=all&per_page=100", parse: (page) => z.array(z.unknown()).parse(page).map(toMilestone) },
  labels: { path: "labels?per_page=100", parse: (page) => z.array(z.unknown()).parse(page).map(toLabel) },
};

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");
const enc = encodeURIComponent;
const repoKey = (repo: RepoRef) => `${repo.owner.toLowerCase()}/${repo.name.toLowerCase()}`;

type Auth = { app: true } | { installation: number } | { user: UserToken };
type Call = { auth: Auth; accept?: string; etag?: string; method?: string; body?: unknown };

/**
 * `GitProviderInterface` over the GitHub REST API: `fetch` and `node:crypto`, no SDK. The App authenticates with a
 * short-lived JWT, then acts through installation tokens (cached until a minute before they expire).
 * Everything GitHub answers is untrusted: shapes are checked, and anything unexpected throws. A throw is a denial for
 * the access checks and an aborted run for discovery, so a failure never grants or forgets anything.
 */
export function createGitHubProvider({ credentials, fetch: send, now = Date.now }: GitHubOptions): GitProviderInterface {
  let signer: { appId: string; key: KeyObject } | undefined;
  const tokens = new Map<number, { token: string; expiresAt: number }>();
  let installationOf = new Map<string, number>();

  async function appJwt(): Promise<string> {
    if (!signer) {
      const found = await credentials();
      if (!found) throw new Error("The GitHub App is not set up yet");
      signer = { appId: found.appId, key: createPrivateKey(found.privateKey) };
    }
    const issuedAt = Math.floor(now() / 1000);
    // Backdated a minute for clock drift; GitHub accepts at most ten minutes.
    const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({ iat: issuedAt - 60, exp: issuedAt + 540, iss: signer.appId }))}`;
    return `${unsigned}.${b64url(createSign("RSA-SHA256").update(unsigned).sign(signer.key))}`;
  }

  async function bearer(auth: Auth): Promise<string> {
    if ("app" in auth) return appJwt();
    if ("user" in auth) return auth.user.reveal();
    const cached = tokens.get(auth.installation);
    if (cached && cached.expiresAt - now() > TOKEN_SKEW_MS) return cached.token;
    const response = await request(`/app/installations/${auth.installation}/access_tokens`, { auth: { app: true }, method: "POST" });
    const made = Token.parse(await response.json());
    tokens.set(auth.installation, { token: made.token, expiresAt: Date.parse(made.expires_at) });
    return made.token;
  }

  async function request(target: string, { auth, accept = "application/vnd.github+json", etag, method = "GET", body }: Call): Promise<Response> {
    return send(target.startsWith("http") ? target : `${GITHUB_API}${target}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        authorization: `Bearer ${await bearer(auth)}`,
        accept,
        "x-github-api-version": "2022-11-28",
        "user-agent": "orrery",
        ...(etag ? { "if-none-match": etag } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
    });
  }

  /**
   * Moves are followed by hand, only inside the API host (a renamed repository answers 301). A 302 is never followed:
   * on the membership endpoints it means "you cannot see the members", and its target would answer another question.
   */
  async function call(target: string, options: Call, expected: readonly number[]): Promise<Response> {
    let response = await request(target, options);
    for (let hops = 0; MOVED.has(response.status) && hops < 3; hops++) {
      const next = response.headers.get("location") ?? "";
      if (!next.startsWith(`${GITHUB_API}/`)) break;
      response = await request(next, options);
    }
    if (!expected.includes(response.status)) {
      const what = `${options.method ?? "GET"} ${target.split("?")[0]}`;
      // A write maps the status to a stable code the caller can act on; reads keep failing closed with a plain error.
      if ("user" in options.auth) throw writeErrorFor(response.status, response.headers.get("x-ratelimit-remaining"), what);
      throw new Error(`GitHub answered ${response.status} to ${what}`);
    }
    return response;
  }

  const json = async (target: string, options: Call) => (await call(target, options, [200])).json();

  async function pages<T>(target: string, auth: Auth, items: (page: unknown) => T[]): Promise<T[]> {
    const out: T[] = [];
    let next: string | undefined = target;
    for (let page = 0; next; page++) {
      if (page === MAX_PAGES) throw new Error("GitHub returned more pages than the hub reads");
      const response: Response = await call(next, { auth }, [200]);
      out.push(...items(await response.json()));
      next = nextPage(response);
    }
    return out;
  }

  function nextPage(response: Response): string | undefined {
    const next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get("link") ?? "")?.[1];
    if (next && !next.startsWith(`${GITHUB_API}/`)) throw new Error("GitHub paginated to a foreign host");
    return next;
  }

  const listInstallations = async (): Promise<InstallationSummary[]> =>
    (await pages("/app/installations?per_page=100", { app: true }, (page) => z.array(Installation).parse(page))).map((i) => ({
      id: i.id,
      accountLogin: i.account.login,
      accountType: i.account.type,
      suspended: i.suspended_at !== null,
      permissions: i.permissions,
    }));

  async function installationFor(path: string): Promise<number> {
    return Id.parse(await json(path, { auth: { app: true } })).id;
  }

  async function repoInstallation(repo: RepoRef): Promise<number> {
    const known = installationOf.get(repoKey(repo));
    if (known !== undefined) return known;
    const id = await installationFor(`/repos/${enc(repo.owner)}/${enc(repo.name)}/installation`);
    installationOf.set(repoKey(repo), id);
    return id;
  }

  /** 204 is yes and 404 is no; anything else (a redirect when the App cannot see the organization's members included) throws. */
  async function yesOrNo(target: string, auth: Auth): Promise<boolean> {
    return (await call(target, { auth }, [204, 404])).status === 204;
  }

  /** Fails closed on anything that is not a token made by `UserToken.from`, a cast installation token included. */
  function as(actor: UserToken): Auth {
    if (!(actor instanceof UserToken)) throw new WriteError("write_user_token_required", "Writes need the user token of the person acting, not an App or installation token.");
    return { user: actor };
  }
  const repoPath = (repo: RepoRef) => `/repos/${enc(repo.owner)}/${enc(repo.name)}`;
  const write = async (actor: UserToken, target: string, method: string, body: unknown, expected = [200]) =>
    (await call(target, { auth: as(actor), method, body }, expected)).json();
  const read = async (actor: UserToken, target: string) => (await call(target, { auth: as(actor) }, [200])).json();

  const orgMember = (installation: number, org: string, login: string) => yesOrNo(`/orgs/${enc(org)}/members/${enc(login)}`, { installation });

  return {
    listInstallations,

    async getApp(): Promise<AppSummary> {
      const app = App.parse(await json("/app", { auth: { app: true } }));
      return { slug: app.slug, ownerLogin: app.owner.login, ownerType: app.owner.type, permissions: app.permissions };
    },

    async listRepositories() {
      const found = new Map<string, number>();
      const out: RepoSummary[] = [];
      for (const installation of (await listInstallations()).filter((i) => !i.suspended)) {
        const rows = await pages(`/installation/repositories?per_page=100`, { installation: installation.id }, (page) => {
          const list = z.object({ repositories: z.array(z.unknown()) }).parse(page).repositories;
          return list.flatMap((row) => {
            const parsed = Repository.safeParse(row);
            return parsed.success ? [parsed.data] : [];
          });
        });
        for (const r of rows) {
          const summary = { githubId: r.id, installationId: installation.id, owner: r.owner.login, name: r.name, defaultBranch: r.default_branch, isPrivate: r.private, archived: r.archived };
          found.set(repoKey(summary), installation.id);
          out.push(summary);
        }
      }
      installationOf = found;
      return out;
    },

    async getUserPermission(repo, username): Promise<RepoPermission> {
      const auth = { installation: await repoInstallation(repo) };
      const base = `/repos/${enc(repo.owner)}/${enc(repo.name)}/collaborators/${enc(username)}`;
      // Collaborator or not first: the permission endpoint also answers "read" for anybody on a public repository.
      if (!(await yesOrNo(base, auth))) return "none";
      return Role.parse(await json(`${base}/permission`, { auth })).role_name;
    },

    async isInstallationMember(login) {
      for (const installation of (await listInstallations()).filter((i) => !i.suspended)) {
        const member =
          installation.accountType === "Organization"
            ? await orgMember(installation.id, installation.accountLogin, login)
            : installation.accountLogin.toLowerCase() === login.toLowerCase();
        if (member) return true;
      }
      return false;
    },

    async isOrgMember(org, login) {
      return orgMember(await installationFor(`/orgs/${enc(org)}/installation`), org, login);
    },

    async isTeamMember(org, teamSlug, login) {
      const auth = { installation: await installationFor(`/orgs/${enc(org)}/installation`) };
      const response = await call(`/orgs/${enc(org)}/teams/${enc(teamSlug)}/memberships/${enc(login)}`, { auth }, [200, 404]);
      return response.status === 200 && Membership.parse(await response.json()).state === "active";
    },

    async getFile(repo, path, etag): Promise<FileResult> {
      const auth = { installation: await repoInstallation(repo) };
      const response = await call(`/repos/${enc(repo.owner)}/${enc(repo.name)}/contents/${enc(path)}`, { auth, etag }, [200, 304, 404]);
      if (response.status === 304) return { kind: "unchanged" };
      if (response.status === 404) return { kind: "absent" };
      const file = File.safeParse(await response.json());
      // A directory (an array), a symlink or a submodule is not a config file.
      if (!file.success || file.data.type !== "file") return { kind: "absent" };
      if (file.data.encoding !== "base64" || file.data.content === undefined) throw new Error(`the file is larger than ${MAX_FILE_BYTES} bytes`);
      return { kind: "found", content: Buffer.from(file.data.content, "base64").toString("utf8"), etag: response.headers.get("etag") ?? "", sha: file.data.sha };
    },

    async getActivity(repo, request, etag): Promise<ActivityResult> {
      const auth = { installation: await repoInstallation(repo) };
      const response = await call(activityPath(repo, request), { auth, etag }, [200, 304]);
      if (response.status === 304) return { kind: "unchanged" };
      return { kind: "found", items: parseActivity(request, await response.json()), etag: response.headers.get("etag") ?? "" };
    },

    async listTracker<K extends keyof TrackerLists>(repo: RepoRef, kind: K, etag?: string): Promise<Listed<TrackerLists[K]>> {
      const auth = { installation: await repoInstallation(repo) };
      const { path, parse } = Reflect.get(TRACKER, kind) as (typeof TRACKER)[K];
      // Only the first page is conditional: its ETag stands for the whole list (any issue change moves it to the top).
      // ponytail: a deleted issue on a later page leaves page one as it was; the webhook covers deletions.
      const first = await call(`${repoPath(repo)}/${path}`, { auth, etag }, [200, 304]);
      if (first.status === 304) return { kind: "unchanged" };
      const items = parse(await first.json());
      const next = nextPage(first);
      if (next) items.push(...(await pages(next, auth, parse)));
      return { kind: "found", items, etag: first.headers.get("etag") ?? "" };
    },

    async createIssue(actor, repo, issue) {
      return toIssue(await write(actor, `${repoPath(repo)}/issues`, "POST", issue, [201]));
    },

    async updateIssue(actor, repo, number, expectedUpdatedAt, patch) {
      const target = `${repoPath(repo)}/issues/${number}`;
      // ponytail: read-then-write leaves a window of one round trip; GitHub has no conditional PATCH on issues.
      assertUnchanged(expectedUpdatedAt, toIssue(await read(actor, target)).updatedAt, `Issue #${number}`);
      return toIssue(await write(actor, target, "PATCH", patch));
    },

    async addComment(actor, repo, issueNumber, body) {
      const c = CommentRow.parse(await write(actor, `${repoPath(repo)}/issues/${issueNumber}/comments`, "POST", { body }, [201]));
      return { id: c.id, body: c.body, url: c.html_url, createdAt: c.created_at };
    },

    async createMilestone(actor, repo, { dueOn, ...rest }) {
      return toMilestone(await write(actor, `${repoPath(repo)}/milestones`, "POST", { ...rest, ...(dueOn === undefined ? {} : { due_on: dueOn }) }, [201]));
    },

    async updateMilestone(actor, repo, number, expectedUpdatedAt, { dueOn, ...rest }) {
      const target = `${repoPath(repo)}/milestones/${number}`;
      assertUnchanged(expectedUpdatedAt, toMilestone(await read(actor, target)).updatedAt, `Milestone ${number}`);
      return toMilestone(await write(actor, target, "PATCH", { ...rest, ...(dueOn === undefined ? {} : { due_on: dueOn }) }));
    },

    async listLabels(actor, repo) {
      return pages(`${repoPath(repo)}/labels?per_page=100`, as(actor), (page) => z.array(z.unknown()).parse(page).map(toLabel));
    },

    async ensureLabel(actor, repo, label) {
      const found = await call(`${repoPath(repo)}/labels/${enc(label.name)}`, { auth: as(actor) }, [200, 404]);
      if (found.status === 200) return { ...toLabel(await found.json()), created: false };
      return { ...toLabel(await write(actor, `${repoPath(repo)}/labels`, "POST", label, [201])), created: true };
    },
  };
}
