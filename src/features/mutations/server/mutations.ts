import type { Capability } from "@/features/access/domain/capabilities";
import type { RateLimiter } from "@/features/api/domain/rate-limit";
import type { AuditEvent } from "@/features/audit/domain/events";
import type { GitProviderInterface, RepoRef } from "@/features/repos/domain/git-provider";
import { UserToken, WRITE_ERRORS, WriteError, type WriteErrorCode } from "@/features/repos/domain/write";
import { isSameOrigin } from "@/features/setup/domain/http";
import { log } from "@/lib/logger";
import { isIdempotencyKey, type Idempotency } from "../domain/idempotency";
import type { Mutation } from "../domain/mutation";

export type Actor = { userId: string; login: string };

/** What a refused write tells every surface (UI, REST, MCP): the same code, JSON path, message, fix and HTTP status. */
export type WriteFailure = { code: WriteErrorCode; path: string; message: string; fix: string; status: number };
export type MutationResult<T> = { ok: true; value: T } | { ok: false; error: WriteFailure };

export type MutationDeps = {
  /** `ORRERY_PUBLIC_URL`'s origin when set: the only origin a browser write may come from. */
  publicOrigin: () => string | null;
  /** The signed-in user behind the session cookie, or `null`. */
  session: (headers: Headers) => Promise<Actor | null>;
  /** Effective access: GitHub's permission intersected with the admin's policy (the same check as reads). */
  capabilities: (repo: RepoRef, login: string) => Promise<ReadonlySet<Capability>>;
  /** Whether the GitHub App installed on the repository holds the write permissions. */
  canWrite: (repo: RepoRef) => Promise<boolean>;
  /** The person's GitHub user token, refreshed if needed; `null` when GitHub no longer renews it. */
  accessToken: (headers: Headers, userId: string) => Promise<string | null>;
  git: GitProviderInterface;
  audit: (event: AuditEvent) => Promise<void>;
  limiter: RateLimiter;
  idempotency: Idempotency<MutationResult<unknown>>;
};

/** Hub-side writes per user and minute, whatever the surface. */
export const WRITES_PER_MINUTE = 30;

const failure = (error: WriteError): WriteFailure => ({ code: error.code, path: error.path, message: error.message, fix: error.fix, status: WRITE_ERRORS[error.code].status });

function asFailure(error: unknown, action: string): WriteFailure {
  if (error instanceof WriteError) return failure(error);
  // Never the error itself: it may quote a request that carried a token.
  log("error", "write failed unexpectedly", { action });
  return failure(new WriteError("write_host_error", "The change could not be made."));
}

/**
 * The one path every write takes, in this order: who is asking (a person's session from this site; never an agent), the
 * input, their right to write on the repository and the App's, the idempotency key, the per-user rate limit, then the
 * write with the person's own GitHub token, and an audit entry (action, repository, number, never the content).
 * Everything fails closed and comes back as a `WriteFailure`: `run` never throws.
 */
export function createMutations(deps: MutationDeps) {
  async function actorOf(headers: Headers): Promise<Actor> {
    // Agents never write: they create proposals, and the person who approves one writes it from their own session.
    if (headers.has("authorization")) throw new WriteError("write_agent_forbidden", "Agents create proposals; a person approves them.");
    if (!isSameOrigin(headers.get("origin"), headers.get("host"), deps.publicOrigin()))
      throw new WriteError("write_origin_invalid", "The change was not sent from this site.");
    const viewer = await deps.session(headers);
    if (!viewer) throw new WriteError("write_unauthenticated", "Sign in to make this change.");
    return viewer;
  }

  function parse<I>(mutation: Mutation<I, unknown>, input: unknown): I {
    const parsed = mutation.input.safeParse(input);
    if (parsed.success) return parsed.data;
    const [issue] = parsed.error.issues;
    throw new WriteError("write_input_invalid", issue.message, issue.path.join("."));
  }

  async function checkAccess(repo: RepoRef, login: string): Promise<void> {
    const granted = await deps.capabilities(repo, login).catch(() => new Set<Capability>());
    // Someone who may not even see the project learns nothing about it.
    if (!granted.has("view")) throw new WriteError("write_not_found", "No such repository, or you may not see it.");
    if (!granted.has("write")) throw new WriteError("write_forbidden", "Your access to this repository does not allow changes.");
    if (!(await deps.canWrite(repo).catch(() => false)))
      throw new WriteError("write_permission_missing", "The GitHub App installed on this repository may not write issues and pull requests yet.");
  }

  async function perform<I, O>(headers: Headers, actor: Actor, mutation: Mutation<I, O>, input: I): Promise<MutationResult<O>> {
    try {
      const raw = await deps.accessToken(headers, actor.userId);
      if (raw === null) throw new WriteError("write_unauthenticated", "GitHub no longer renews your access: sign in again.");
      const value = await mutation.apply(deps.git, UserToken.from(raw), input);
      const { repo, number } = mutation.target(input);
      await deps.audit({
        event: "write_performed",
        actor: actor.login,
        repository: `${repo.owner}/${repo.name}`,
        detail: { action: mutation.action, ...(number === undefined ? {} : { number: String(number) }) },
      });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: asFailure(error, mutation.action) };
    }
  }

  return {
    /**
     * Runs `mutation` for whoever `headers` belong to. `idempotencyKey` is made up by the caller once per change and
     * sent again on a retry: the retry gets the first result and nothing is written twice.
     */
    async run<I, O>(headers: Headers, mutation: Mutation<I, O>, input: unknown, idempotencyKey: unknown): Promise<MutationResult<O>> {
      try {
        const actor = await actorOf(headers);
        const parsed = parse(mutation, input);
        if (!isIdempotencyKey(idempotencyKey))
          throw new WriteError("write_input_invalid", "Send an idempotency key of 16 to 128 letters, digits, - or _.", "idempotencyKey");
        await checkAccess(mutation.target(parsed).repo, actor.login);

        // From here to `remember`, no await: two identical requests cannot both get through.
        const key = `${actor.userId}|${idempotencyKey}`;
        const fingerprint = JSON.stringify([mutation.action, parsed]);
        const seen = deps.idempotency.check(key, fingerprint);
        if (seen.kind === "replay") return (await seen.result) as MutationResult<O>;
        if (seen.kind === "reused") throw new WriteError("write_idempotency_key_reused", "This idempotency key was already used for another change.", "idempotencyKey");
        if (!deps.limiter.take(actor.userId).ok) throw new WriteError("write_throttled", `More than ${WRITES_PER_MINUTE} changes in a minute.`);
        const result = perform(headers, actor, mutation, parsed);
        deps.idempotency.remember(key, fingerprint, result);
        return await result;
      } catch (error) {
        return { ok: false, error: asFailure(error, mutation.action) };
      }
    },
  };
}

export type Mutations = ReturnType<typeof createMutations>;
