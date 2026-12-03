/**
 * Writes to a Git host (issues, comments, milestones, labels) always act as the person who asked, with their own
 * user-to-server token: the host applies that person's rights and attributes the change to them. The App's
 * installation token never writes.
 */

/**
 * Error catalog of writes. Same shape and rules as the other catalogs: stable codes (never renamed or reused once
 * released), a message that never contains a token, a suggested fix, and the HTTP status the REST API answers with.
 */
export const WRITE_ERRORS = {
  write_user_token_required: { status: 401, fix: "Act with the GitHub user token of the person making the change (it starts with ghu_), never the App's installation token." },
  write_conflict: { status: 409, fix: "Reload the item, check what changed since you read it, then apply your change again." },
  write_forbidden: { status: 403, fix: "Ask a maintainer of the repository for write access, or let someone who has it make the change." },
  write_not_found: { status: 404, fix: "Check the repository, issue or milestone still exists and that you can see it." },
  write_gone: { status: 410, fix: "The item was deleted or the feature (issues, for example) is turned off on the repository: turn it back on or pick another item." },
  write_invalid: { status: 422, fix: "Fix the fields GitHub refused (an unknown label, assignee or milestone, or a missing title), then retry." },
  write_rate_limited: { status: 429, fix: "Wait for GitHub's rate limit to reset (a few minutes at most), then retry." },
  write_host_error: { status: 502, fix: "GitHub could not take the change right now. Retry later; check githubstatus.com if it persists." },
  write_unauthenticated: { status: 401, fix: "Sign in with GitHub again." },
  write_origin_invalid: { status: 403, fix: "Send the change from this site, not from another page." },
  write_permission_missing: {
    status: 403,
    fix: "An instance admin grants Issues and Pull requests (read and write) in the App's settings, then the installation's owner accepts the new permissions on GitHub. /admin shows both.",
  },
  write_input_invalid: { status: 400, fix: "Fix the field at the given path (a title is at most 256 characters, a body at most 64 KB), then retry." },
  write_idempotency_key_reused: { status: 422, fix: "Use a new idempotency key for a different change; reuse a key only to retry the very same change." },
  write_throttled: { status: 429, fix: "Too many changes in a minute: wait a minute, then retry." },
  write_agent_forbidden: { status: 403, fix: "Create a proposal instead: a person with write access approves it from the hub, and it is made with their GitHub access." },
} as const;

export type WriteErrorCode = keyof typeof WRITE_ERRORS;

/** A refused write: a stable code, the JSON path of the faulty input (empty when none), a message and a suggested fix. */
export class WriteError extends Error {
  readonly fix: string;
  constructor(
    readonly code: WriteErrorCode,
    message: string,
    readonly path = "",
  ) {
    super(message);
    this.name = "WriteError";
    this.fix = Reflect.get(WRITE_ERRORS, code).fix;
  }
}

/**
 * The user-to-server token of the person who acts. Only `UserToken.from` makes one, and it refuses anything else than
 * a GitHub user token (`ghu_`), the App's installation tokens (`ghs_`) first: the write methods cannot be handed the
 * wrong token by mistake. The value never prints: it shows up as `[user token]` in logs and JSON.
 */
export class UserToken {
  readonly #value: string;
  private constructor(value: string) {
    this.#value = value;
  }
  static from(value: string): UserToken {
    if (!/^ghu_[A-Za-z0-9_]+$/.test(value)) throw new WriteError("write_user_token_required", "Writes need the user token of the person acting, not an App or installation token.");
    return new UserToken(value);
  }
  /** The raw value, for the Authorization header only. */
  reveal(): string {
    return this.#value;
  }
  toString(): string {
    return "[user token]";
  }
  toJSON(): string {
    return "[user token]";
  }
}

/** The error a write gets for an HTTP status GitHub answered instead of a success. A 403 with no request left is a rate limit. */
export function writeErrorFor(status: number, rateLimitRemaining: string | null, what: string): WriteError {
  const said = `GitHub answered ${status} to ${what}`;
  if (status === 429 || (status === 403 && rateLimitRemaining === "0")) return new WriteError("write_rate_limited", said);
  if (status === 403 || status === 401) return new WriteError("write_forbidden", said);
  if (status === 404) return new WriteError("write_not_found", said);
  if (status === 410) return new WriteError("write_gone", said);
  if (status === 422) return new WriteError("write_invalid", said);
  return new WriteError("write_host_error", said);
}

/** The item changed since the caller read it when its `updated_at` differs from the one the caller sends. */
export function assertUnchanged(expectedUpdatedAt: string, actualUpdatedAt: string, what: string): void {
  if (Date.parse(expectedUpdatedAt) !== Date.parse(actualUpdatedAt))
    throw new WriteError("write_conflict", `${what} changed since it was read (expected ${expectedUpdatedAt}, now ${actualUpdatedAt}).`, "expectedUpdatedAt");
}

export type IssueState = "open" | "closed";

export type Issue = {
  number: number;
  title: string;
  body: string | null;
  state: IssueState;
  labels: string[];
  assignees: string[];
  /** Milestone number, or `null`. */
  milestone: number | null;
  updatedAt: string;
  url: string;
};

export type NewIssue = { title: string; body?: string; labels?: string[]; assignees?: string[]; milestone?: number };
/** Only the fields given change. `labels` and `assignees` replace the whole list; `milestone: null` clears it. */
export type IssuePatch = Partial<{ title: string; body: string; state: IssueState; labels: string[]; assignees: string[]; milestone: number | null }>;

export type Comment = { id: number; body: string; url: string; createdAt: string };

export type Milestone = { number: number; title: string; description: string | null; state: IssueState; dueOn: string | null; updatedAt: string; url: string };
export type NewMilestone = { title: string; description?: string; dueOn?: string; state?: IssueState };
export type MilestonePatch = Partial<{ title: string; description: string; dueOn: string | null; state: IssueState }>;

export type Label = { name: string; color: string; description: string | null };
