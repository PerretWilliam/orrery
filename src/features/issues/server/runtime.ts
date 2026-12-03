import { getGitProvider } from "@/features/repos/server/runtime";
import { getDb } from "@/lib/db/instance";
import { globalSingleton } from "@/lib/singleton";
import { createMirrorStore } from "./drizzle-store";
import { createIssueMirror } from "./mirror";

/** The process's issue mirror, on the database and the shared GitHub adapter. */
export const getIssueMirror = () => globalSingleton("issue-mirror", () => createIssueMirror({ store: createMirrorStore(getDb()), git: getGitProvider(), now: () => new Date() }));
