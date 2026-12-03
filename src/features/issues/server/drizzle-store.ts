import { and, arrayContains, desc, eq, inArray, isNotNull, isNull, lt, notInArray, sql } from "drizzle-orm";
import type { IssueState } from "@/features/repos/domain/write";
import type { Db } from "@/lib/db/client";
import { mirroredIssues, mirroredLabels, mirroredMilestones, mirrorSync, repositories } from "@/lib/db/schema";
import { latestByKey } from "../domain/mirror";
import type { MirrorStore } from "./store";

/** Rows per insert: well under Postgres' 65535 parameters per statement. */
const CHUNK = 1000;
const chunks = <T>(items: readonly T[]) => Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, i) => items.slice(i * CHUNK, (i + 1) * CHUNK));
const iso = (date: Date | null) => date && date.toISOString();
const notProjects = (db: Db) => db.select({ id: repositories.id }).from(repositories).where(isNull(repositories.configFile));

/** Drizzle implementation of `MirrorStore`. Excluded from unit coverage; tests/integration/issue-mirror-store.test.ts runs it on Postgres. */
export function createMirrorStore(db: Db): MirrorStore {
  return {
    async projectId(repo) {
      const which =
        typeof repo === "number"
          ? eq(repositories.githubId, repo)
          : sql`lower(${repositories.owner}) = lower(${repo.owner}) and lower(${repositories.name}) = lower(${repo.name})`;
      const [row] = await db
        .select({ id: repositories.id })
        .from(repositories)
        .where(and(which, isNotNull(repositories.configFile)));
      return row?.id ?? null;
    },

    async projects() {
      return db.select({ owner: repositories.owner, name: repositories.name }).from(repositories).where(isNotNull(repositories.configFile));
    },

    async purgeNonProjects() {
      await db.transaction(async (tx) => {
        for (const table of [mirroredIssues, mirroredMilestones, mirroredLabels, mirrorSync]) await tx.delete(table).where(inArray(table.repositoryId, notProjects(db)));
      });
    },

    async saveIssues(projectId, issues, missingBefore) {
      const latest = latestByKey(issues, (i) => i.number);
      await db.transaction(async (tx) => {
        for (const chunk of chunks(latest))
          await tx
            .insert(mirroredIssues)
            .values(chunk.map((i) => ({ repositoryId: projectId, number: i.number, title: i.title, state: i.state, labels: i.labels, assignees: i.assignees, milestone: i.milestone, updatedAt: new Date(i.updatedAt) })))
            .onConflictDoUpdate({
              target: [mirroredIssues.repositoryId, mirroredIssues.number],
              set: { title: sql`excluded.title`, state: sql`excluded.state`, labels: sql`excluded.labels`, assignees: sql`excluded.assignees`, milestone: sql`excluded.milestone`, updatedAt: sql`excluded.updated_at` },
              // GitHub wins: an older version never replaces a newer one, and nothing brings back a removed issue.
              setWhere: sql`not ${mirroredIssues.deleted} and ${mirroredIssues.updatedAt} <= excluded.updated_at`,
            });
        if (missingBefore)
          await tx
            .update(mirroredIssues)
            .set({ deleted: true })
            .where(
              and(
                eq(mirroredIssues.repositoryId, projectId),
                eq(mirroredIssues.deleted, false),
                lt(mirroredIssues.updatedAt, missingBefore),
                latest.length === 0 ? undefined : notInArray(mirroredIssues.number, latest.map((i) => i.number)),
              ),
            );
      });
    },

    async removeIssue(projectId, number, updatedAt) {
      await db
        .insert(mirroredIssues)
        .values({ repositoryId: projectId, number, title: "", state: "closed", labels: [], assignees: [], milestone: null, updatedAt: new Date(updatedAt), deleted: true })
        .onConflictDoUpdate({
          target: [mirroredIssues.repositoryId, mirroredIssues.number],
          set: { deleted: true, updatedAt: sql`greatest(${mirroredIssues.updatedAt}, excluded.updated_at)` },
        });
    },

    async saveMilestones(projectId, milestones, missingBefore) {
      const latest = latestByKey(milestones, (m) => m.number);
      await db.transaction(async (tx) => {
        for (const chunk of chunks(latest))
          await tx
            .insert(mirroredMilestones)
            .values(
              chunk.map((m) => ({
                repositoryId: projectId,
                number: m.number,
                title: m.title,
                description: m.description,
                state: m.state,
                dueOn: m.dueOn === null ? null : new Date(m.dueOn),
                updatedAt: new Date(m.updatedAt),
              })),
            )
            .onConflictDoUpdate({
              target: [mirroredMilestones.repositoryId, mirroredMilestones.number],
              set: { title: sql`excluded.title`, description: sql`excluded.description`, state: sql`excluded.state`, dueOn: sql`excluded.due_on`, updatedAt: sql`excluded.updated_at` },
              setWhere: sql`not ${mirroredMilestones.deleted} and ${mirroredMilestones.updatedAt} <= excluded.updated_at`,
            });
        if (missingBefore)
          await tx
            .update(mirroredMilestones)
            .set({ deleted: true })
            .where(
              and(
                eq(mirroredMilestones.repositoryId, projectId),
                eq(mirroredMilestones.deleted, false),
                lt(mirroredMilestones.updatedAt, missingBefore),
                latest.length === 0 ? undefined : notInArray(mirroredMilestones.number, latest.map((m) => m.number)),
              ),
            );
      });
    },

    async removeMilestone(projectId, number, updatedAt) {
      await db.transaction(async (tx) => {
        await tx
          .insert(mirroredMilestones)
          .values({ repositoryId: projectId, number, title: "", description: null, state: "closed", dueOn: null, updatedAt: new Date(updatedAt), deleted: true })
          .onConflictDoUpdate({
            target: [mirroredMilestones.repositoryId, mirroredMilestones.number],
            set: { deleted: true, updatedAt: sql`greatest(${mirroredMilestones.updatedAt}, excluded.updated_at)` },
          });
        await tx
          .update(mirroredIssues)
          .set({ milestone: null })
          .where(and(eq(mirroredIssues.repositoryId, projectId), eq(mirroredIssues.milestone, number)));
      });
    },

    async replaceLabels(projectId, labels) {
      const latest = latestByKey(labels, (l) => l.name);
      await db.transaction(async (tx) => {
        await tx.delete(mirroredLabels).where(
          and(
            eq(mirroredLabels.repositoryId, projectId),
            latest.length === 0 ? undefined : notInArray(mirroredLabels.name, latest.map((l) => l.name)),
          ),
        );
        for (const chunk of chunks(latest))
          await tx
            .insert(mirroredLabels)
            .values(chunk.map((l) => ({ repositoryId: projectId, ...l })))
            .onConflictDoUpdate({ target: [mirroredLabels.repositoryId, mirroredLabels.name], set: { color: sql`excluded.color`, description: sql`excluded.description` } });
      });
    },

    async saveLabel(projectId, label, previousName) {
      await db.transaction(async (tx) => {
        if (previousName !== null && previousName !== label.name) {
          await tx.delete(mirroredLabels).where(and(eq(mirroredLabels.repositoryId, projectId), eq(mirroredLabels.name, previousName)));
          await tx
            .update(mirroredIssues)
            .set({ labels: sql`array_replace(${mirroredIssues.labels}, ${previousName}::text, ${label.name}::text)` })
            .where(and(eq(mirroredIssues.repositoryId, projectId), arrayContains(mirroredIssues.labels, [previousName])));
        }
        await tx
          .insert(mirroredLabels)
          .values({ repositoryId: projectId, ...label })
          .onConflictDoUpdate({ target: [mirroredLabels.repositoryId, mirroredLabels.name], set: { color: label.color, description: label.description } });
      });
    },

    async removeLabel(projectId, name) {
      await db.transaction(async (tx) => {
        await tx.delete(mirroredLabels).where(and(eq(mirroredLabels.repositoryId, projectId), eq(mirroredLabels.name, name)));
        await tx
          .update(mirroredIssues)
          .set({ labels: sql`array_remove(${mirroredIssues.labels}, ${name}::text)` })
          .where(and(eq(mirroredIssues.repositoryId, projectId), arrayContains(mirroredIssues.labels, [name])));
      });
    },

    async etags(projectId) {
      const [row] = await db.select().from(mirrorSync).where(eq(mirrorSync.repositoryId, projectId));
      return { issues: row?.issuesEtag ?? null, milestones: row?.milestonesEtag ?? null, labels: row?.labelsEtag ?? null };
    },

    async saveEtags(projectId, etags, now) {
      const values = { issuesEtag: etags.issues, milestonesEtag: etags.milestones, labelsEtag: etags.labels, syncedAt: now };
      await db
        .insert(mirrorSync)
        .values({ repositoryId: projectId, ...values })
        .onConflictDoUpdate({ target: mirrorSync.repositoryId, set: values });
    },

    async issues(projectId, { labels, milestone }) {
      const rows = await db
        .select()
        .from(mirroredIssues)
        .where(
          and(
            eq(mirroredIssues.repositoryId, projectId),
            eq(mirroredIssues.deleted, false),
            labels?.length ? arrayContains(mirroredIssues.labels, [...labels]) : undefined,
            milestone === undefined ? undefined : milestone === null ? isNull(mirroredIssues.milestone) : eq(mirroredIssues.milestone, milestone),
          ),
        )
        .orderBy(desc(mirroredIssues.updatedAt), desc(mirroredIssues.number));
      return rows.map((r) => ({
        number: r.number,
        title: r.title,
        state: r.state as IssueState, // the table's check constraint allows nothing else
        labels: r.labels,
        assignees: r.assignees,
        milestone: r.milestone,
        updatedAt: r.updatedAt.toISOString(),
      }));
    },

    async milestones(projectId) {
      const m = mirroredMilestones;
      const i = mirroredIssues;
      const rows = await db
        .select({
          number: m.number,
          title: m.title,
          description: m.description,
          state: m.state,
          dueOn: m.dueOn,
          updatedAt: m.updatedAt,
          openIssues: sql<number>`count(*) filter (where ${i.state} = 'open')`.mapWith(Number),
          closedIssues: sql<number>`count(*) filter (where ${i.state} = 'closed')`.mapWith(Number),
        })
        .from(m)
        .leftJoin(i, and(eq(i.repositoryId, m.repositoryId), eq(i.milestone, m.number), eq(i.deleted, false)))
        .where(and(eq(m.repositoryId, projectId), eq(m.deleted, false)))
        .groupBy(m.repositoryId, m.number)
        .orderBy(sql`${m.dueOn} asc nulls last`, m.number);
      return rows.map((r) => ({ ...r, state: r.state as IssueState, dueOn: iso(r.dueOn), updatedAt: r.updatedAt.toISOString() }));
    },

    async labels(projectId) {
      return db
        .select({ name: mirroredLabels.name, color: mirroredLabels.color, description: mirroredLabels.description })
        .from(mirroredLabels)
        .where(eq(mirroredLabels.repositoryId, projectId))
        .orderBy(mirroredLabels.name);
    },
  };
}
