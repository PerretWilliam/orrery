import { z } from "zod";
import type { GitProviderInterface, RepoRef } from "@/features/repos/domain/git-provider";
import type { Issue, UserToken } from "@/features/repos/domain/write";

/**
 * One kind of write. The framework runs every check before `apply` and never lets anything else reach the Git host:
 * a new write (an action of the UI, a REST route, an accepted proposal) is a new `Mutation`, never a new code path.
 */
export type Mutation<Input, Output> = {
  /** Stable name, recorded in the audit log, e.g. `issue.update`. Never renamed once released. */
  action: string;
  /** Validates and bounds everything the caller sends. Unknown keys are refused. */
  input: z.ZodType<Input>;
  /** The repository and item touched: what access is checked on and what the audit log records. */
  target: (input: Input) => { repo: RepoRef; number?: number };
  /** The write itself, with the token of the person acting. */
  apply: (git: GitProviderInterface, actor: UserToken, input: Input) => Promise<Output>;
};

export const TITLE_MAX = 256;
/** Bytes, in UTF-8. */
export const BODY_MAX_BYTES = 64 * 1024;

const utf8 = new TextEncoder();
const owner = z.string().regex(/^[A-Za-z0-9-]{1,39}$/);
const repoName = z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/);
const itemNumber = z.number().int().positive().max(2_147_483_647);
const title = z.string().trim().min(1).max(TITLE_MAX);
const body = z.string().refine((text) => utf8.encode(text).length <= BODY_MAX_BYTES, { message: `At most ${BODY_MAX_BYTES} bytes` });
const login = z.string().regex(/^[A-Za-z0-9-]{1,39}$/);
const label = z.string().min(1).max(50);

const IssuePatch = z
  .strictObject({
    title,
    body,
    state: z.enum(["open", "closed"]),
    labels: z.array(label).max(100),
    assignees: z.array(login).max(10),
    milestone: itemNumber.nullable(),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Change at least one field" });

const UpdateIssueInput = z.strictObject({
  owner,
  name: repoName,
  number: itemNumber,
  /** `updatedAt` of the issue as the person last saw it: a change made since then is a `write_conflict`. */
  expectedUpdatedAt: z.iso.datetime({ offset: true }),
  patch: IssuePatch,
});
export type UpdateIssueInput = z.infer<typeof UpdateIssueInput>;

/** Edit an issue: title, body, state, labels, assignees or milestone. Refused with `write_conflict` if it changed since it was read. */
export const updateIssue: Mutation<UpdateIssueInput, Issue> = {
  action: "issue.update",
  input: UpdateIssueInput,
  target: (input) => ({ repo: { owner: input.owner, name: input.name }, number: input.number }),
  apply: (git, actor, input) => git.updateIssue(actor, { owner: input.owner, name: input.name }, input.number, input.expectedUpdatedAt, input.patch),
};
