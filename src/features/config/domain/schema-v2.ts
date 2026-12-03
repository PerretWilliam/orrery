import { z } from "zod";
import { LIMITS } from "./limits";
import { checkConfig, configFields, ConfigV1, failWith, field } from "./schema-v1";

// Stryker disable StringLiteral,ObjectLiteral,ArrayDeclaration: the remaining literals are documentation text and examples
// (checked by the JSON Schema test) or enum values and defaults asserted exactly by schema-v2.test.ts.
/**
 * `.hub.yml` version 2: everything of version 1, plus the optional `board` and `planning` blocks.
 * Same rules as version 1: unknown fields are rejected, every field has a description and an example.
 * Later blocks (such as `summary` or `history`) are added as further optional root fields.
 */

const COLUMN_ID = /^[a-z][a-z0-9-]{0,63}$/;
/** A GitHub label name: 1 to 50 characters, no line breaks. */
const label = z.string().max(50).regex(/^[^\n\r]+$/);

const BoardColumn = z.strictObject({
  id: field(z.string().regex(COLUMN_ID), "Unique column id, `^[a-z][a-z0-9-]{0,63}$`.", "doing"),
  title: field(z.string().min(1).max(80), "Column heading.", "Doing"),
  label: field(
    label.optional(),
    "Issue label that places an open issue in this column, unique across columns (case ignored). An open issue with none of the column labels goes to the first column without one.",
    "status:doing",
  ),
  closes: field(
    z.boolean().default(false),
    "Closed issues are shown in this column, and moving an issue here closes it. One column at most.",
    true,
  ),
});

const Board = z.strictObject({
  columns: field(
    z.array(BoardColumn).min(1).max(LIMITS.maxBoardColumns),
    `Columns of the board, in display order, 1 to ${LIMITS.maxBoardColumns}.`,
    [
      { id: "todo", title: "To do", label: "status:todo" },
      { id: "doing", title: "Doing", label: "status:doing" },
      { id: "done", title: "Done", closes: true },
    ],
  ),
  filter: field(
    z
      .strictObject({
        labels: field(
          z.array(label).max(LIMITS.maxBoardColumns).default([]),
          "Only issues that carry all of these labels. Empty: every issue.",
          ["team:web"],
        ),
        milestone: field(
          z.string().min(1).max(255).nullable().default(null),
          "Only issues of the milestone with this title. `null`: any milestone or none.",
          "Season 3",
        ),
      })
      .default({ labels: [], milestone: null }),
    "Which issues of the repository the board shows.",
    { labels: [], milestone: null },
  ),
});

const Planning = z
  .strictObject({
    enabled: field(z.boolean().default(true), "Show the planning page. `false` hides it and keeps the settings.", true),
    milestones: field(z.boolean().default(true), "Show milestones on their due date.", true),
    releases: field(z.boolean().default(true), "Show releases on their publication date.", true),
    closed_milestones: field(z.boolean().default(false), "Also show closed milestones.", false),
    view: field(z.enum(["month", "list"]).default("month"), "Opening view: a month calendar or a dated list.", "month"),
  })
  .refine((planning) => planning.milestones || planning.releases, "Show milestones, releases or both");

export const ConfigV2 = z
  .strictObject({
    version: field(z.literal(2), "Schema version. 2 adds the `board` and `planning` blocks to version 1.", 2),
    ...configFields,
    board: field(Board.optional(), "Kanban board of the repository's issues; a column is an issue label.", {
      columns: [
        { id: "todo", title: "To do", label: "status:todo" },
        { id: "done", title: "Done", closes: true },
      ],
    }),
    planning: field(Planning.optional(), "Calendar of the repository's milestones and releases.", { view: "month" }),
  })
  .superRefine((config, ctx) => {
    checkConfig(config, ctx);
    const columns = config.board?.columns ?? [];
    const fail = failWith(ctx);
    const ids = new Set<string>();
    const labels = new Set<string>();
    let closes = false;
    columns.forEach((column, c) => {
      const at = ["board", "columns", c];
      if (ids.has(column.id)) fail("config_board_duplicate_column", [...at, "id"], `Duplicate column id "${column.id}"`);
      ids.add(column.id);
      const name = column.label?.toLowerCase();
      if (name !== undefined && labels.has(name)) fail("config_board_duplicate_label", [...at, "label"], "Another column already uses this label");
      if (name !== undefined) labels.add(name);
      if (column.closes && closes) fail("config_board_multiple_closes", [...at, "closes"], "Only one column may close issues");
      closes ||= column.closes;
    });
  });

export type ConfigV2 = z.infer<typeof ConfigV2>;
export type Board = z.infer<typeof Board>;
export type BoardColumn = z.infer<typeof BoardColumn>;
export type Planning = z.infer<typeof Planning>;

/** Any supported `.hub.yml`. Narrow on `version`; `board` and `planning` exist only in version 2. */
export const Config = z.discriminatedUnion("version", [ConfigV1, ConfigV2]);
export type Config = ConfigV1 | ConfigV2;
