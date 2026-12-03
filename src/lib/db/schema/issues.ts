import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { repositories } from "./repos";

// Local mirror of each project's issues, milestones and labels (GitHub stays the source of truth). Every text column is
// untrusted source data. A deleted or transferred item stays as a tombstone (`deleted`) so that a late delivery about it
// cannot bring it back; reads skip tombstones.
export const mirroredIssues = pgTable(
  "mirrored_issues",
  {
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    state: text("state").notNull(),
    labels: text("labels").array().notNull(),
    assignees: text("assignees").array().notNull(),
    milestone: integer("milestone"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    deleted: boolean("deleted").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.repositoryId, t.number] }),
    // Kanban columns are `status:*` labels: filter by label inside one project.
    index("mirrored_issues_labels_idx").using("gin", t.labels),
    index("mirrored_issues_milestone_idx").on(t.repositoryId, t.milestone),
    check("mirrored_issues_state_known", sql`${t.state} in ('open', 'closed')`),
  ],
);

export const mirroredMilestones = pgTable(
  "mirrored_milestones",
  {
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    state: text("state").notNull(),
    dueOn: timestamp("due_on", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    deleted: boolean("deleted").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.repositoryId, t.number] }), check("mirrored_milestones_state_known", sql`${t.state} in ('open', 'closed')`)],
);

// Labels carry no `updated_at` on GitHub: the last change received wins, and the next poll puts GitHub's list back.
export const mirroredLabels = pgTable(
  "mirrored_labels",
  {
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull(),
    description: text("description"),
  },
  (t) => [primaryKey({ columns: [t.repositoryId, t.name] })],
);

// ETags of the three lists of the last poll, so an unchanged list costs one 304.
export const mirrorSync = pgTable("mirror_sync", {
  repositoryId: uuid("repository_id")
    .primaryKey()
    .references(() => repositories.id, { onDelete: "cascade" }),
  issuesEtag: text("issues_etag"),
  milestonesEtag: text("milestones_etag"),
  labelsEtag: text("labels_etag"),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
});
