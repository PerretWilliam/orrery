// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const store = { tag: "store" };
const git = { tag: "git" };
const createIssueMirror = vi.fn((...[]: [unknown]) => ({ tag: "mirror" }));
vi.mock("@/lib/db/instance", () => ({ getDb: () => "db" }));
vi.mock("@/features/repos/server/runtime", () => ({ getGitProvider: () => git }));
vi.mock("./drizzle-store", () => ({ createMirrorStore: (db: unknown) => (db === "db" ? store : undefined) }));
vi.mock("./mirror", () => ({ createIssueMirror: (deps: unknown) => createIssueMirror(deps) }));

import { getIssueMirror } from "./runtime";

describe("getIssueMirror", () => {
  it("is built once, on the database and the shared GitHub adapter", () => {
    expect(getIssueMirror()).toBe(getIssueMirror());
    expect(createIssueMirror).toHaveBeenCalledTimes(1);
    expect(createIssueMirror).toHaveBeenCalledWith(expect.objectContaining({ store, git }));
    const { now } = createIssueMirror.mock.calls[0][0] as { now: () => Date };
    expect(now()).toBeInstanceOf(Date);
  });
});
