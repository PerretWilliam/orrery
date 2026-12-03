import { getAccessPolicy } from "@/features/access/server/runtime";
import { createRateLimiter } from "@/features/api/domain/rate-limit";
import { getAudit } from "@/features/audit/server/runtime";
import { currentViewer, getAuthContext } from "@/features/auth/server/runtime";
import { getGitProvider } from "@/features/repos/server/runtime";
import { baseUrlFrom } from "@/features/setup/domain/manifest";
import { globalSingleton } from "@/lib/singleton";
import { createIdempotency } from "../domain/idempotency";
import { updateIssue } from "../domain/mutation";
import { createMutations, WRITES_PER_MINUTE, type MutationResult } from "./mutations";

/** The one write framework of the process. */
export const getMutations = () =>
  globalSingleton("mutations", () =>
    createMutations({
      publicOrigin: () => baseUrlFrom({ publicUrl: process.env.ORRERY_PUBLIC_URL }),
      session: async (headers) => {
        const viewer = await currentViewer(headers);
        return viewer && { userId: viewer.userId, login: viewer.login };
      },
      capabilities: (repo, login) => getAccessPolicy().capabilities(repo, login),
      // ponytail: fails closed until the App's write permission check lands (#74), then `getWriteAccess().canWrite`.
      canWrite: async () => false,
      accessToken: async (headers, userId) => {
        const answer = await (await getAuthContext(headers))?.service.accessToken(userId);
        return answer?.ok ? answer.token : null;
      },
      git: getGitProvider(),
      audit: (event) => getAudit().record(event),
      limiter: createRateLimiter({ limit: WRITES_PER_MINUTE }),
      idempotency: createIdempotency<MutationResult<unknown>>({ now: Date.now }),
    }),
  );

/** Edits an issue for whoever `headers` belong to. For a server action, pass `await headers()`. */
export const editIssue = (headers: Headers, input: unknown, idempotencyKey: unknown) => getMutations().run(headers, updateIssue, input, idempotencyKey);
