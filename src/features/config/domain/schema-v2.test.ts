import { describe, expect, it } from "vitest";
import { parseConfig } from "./parse-config";
import { Config, ConfigV2 } from "./schema-v2";

const base = { version: 2, project: { name: "X" }, pages: [{ id: "p", title: "P", widgets: [] }] };
const columns = [
  { id: "todo", title: "To do", label: "status:todo" },
  { id: "doing", title: "Doing", label: "status:doing" },
  { id: "done", title: "Done", closes: true },
];
const board = (extra: Record<string, unknown> = {}) => ({ ...base, board: { columns, ...extra } });

/** `code path` of each issue, as the UI, CLI, API and MCP show them. */
const issues = (config: unknown): string[] => {
  const result = parseConfig(JSON.stringify(config));
  return result.ok ? [] : result.issues.map((issue) => `${issue.code} ${issue.path}`);
};

describe("schema v2", () => {
  it("accepts the version 1 fields alone", () => {
    expect(ConfigV2.parse(base)).toEqual({ ...base, sources: {} });
  });

  it("accepts the documented example and fills defaults", () => {
    const yaml = `version: 2
project: { name: X }
pages: [{ id: p, title: P, widgets: [] }]
board:
  columns:
    - { id: todo, title: To do, label: "status:todo" }
    - { id: doing, title: Doing, label: "status:doing" }
    - { id: done, title: Done, closes: true }
  filter: { labels: [], milestone: null }
planning: {}
`;
    const result = parseConfig(yaml);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.config).toEqual({
      ...base,
      sources: {},
      board: {
        columns: [
          { id: "todo", title: "To do", label: "status:todo", closes: false },
          { id: "doing", title: "Doing", label: "status:doing", closes: false },
          { id: "done", title: "Done", closes: true },
        ],
        filter: { labels: [], milestone: null },
      },
      planning: { enabled: true, milestones: true, releases: true, closed_milestones: false, view: "month" },
    });
  });

  it("defaults the filter and keeps a set one", () => {
    expect(ConfigV2.parse(board()).board?.filter).toEqual({ labels: [], milestone: null });
    expect(ConfigV2.parse(board({ filter: { labels: ["team:web"], milestone: "Season 3" } })).board?.filter).toEqual({ labels: ["team:web"], milestone: "Season 3" });
    expect(ConfigV2.parse(board({ filter: { milestone: "S" } })).board?.filter).toEqual({ labels: [], milestone: "S" });
  });

  it("keeps planning options as written", () => {
    const planning = { enabled: false, milestones: false, releases: true, closed_milestones: true, view: "list" };
    expect(ConfigV2.parse({ ...base, planning }).planning).toEqual(planning);
    expect(ConfigV2.parse({ ...base, planning: { releases: false } }).planning?.milestones).toBe(true);
  });

  it("allows 20 columns, no label and no closing column", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, title: "C" }));
    expect(issues({ ...base, board: { columns: twenty } })).toEqual([]);
    expect(issues({ ...base, board: { columns: [{ id: "a", title: "A", label: "x".repeat(50) }] } })).toEqual([]);
  });

  it("is checked with the version 1 rules too", () => {
    expect(issues({ ...board(), pages: [{ id: "p", title: "P", widgets: [{ type: "kpi", source: "nope", path: "a", label: "L" }] }] })).toEqual([
      "config_unknown_source pages[0].widgets[0].source",
    ]);
  });

  it.each<[string, unknown, string[]]>([
    ["duplicate column id", board({ columns: [...columns, { id: "todo", title: "Again" }] }), ["config_board_duplicate_column board.columns[3].id"]],
    ["duplicate label", board({ columns: [...columns, { id: "x", title: "X", label: "status:todo" }] }), ["config_board_duplicate_label board.columns[3].label"]],
    ["duplicate label in another case", board({ columns: [...columns, { id: "x", title: "X", label: "Status:Doing" }] }), ["config_board_duplicate_label board.columns[3].label"]],
    ["two closing columns", board({ columns: [...columns, { id: "x", title: "X", closes: true }] }), ["config_board_multiple_closes board.columns[3].closes"]],
    ["closing column first", board({ columns: [{ id: "a", title: "A", closes: true }, { id: "b", title: "B", closes: true }, { id: "c", title: "C", closes: true }] }), [
      "config_board_multiple_closes board.columns[1].closes",
      "config_board_multiple_closes board.columns[2].closes",
    ]],
    ["21 columns", { ...base, board: { columns: Array.from({ length: 21 }, (_, i) => ({ id: `c${i}`, title: "C" })) } }, ["config_invalid_value board.columns"]],
    ["no columns", { ...base, board: { columns: [] } }, ["config_invalid_value board.columns"]],
    ["missing columns", { ...base, board: {} }, ["config_required board.columns"]],
    ["missing title", board({ columns: [{ id: "a" }] }), ["config_required board.columns[0].title"]],
    ["bad column id", board({ columns: [{ id: "To do", title: "A" }] }), ["config_invalid_value board.columns[0].id"]],
    ["empty title", board({ columns: [{ id: "a", title: "" }] }), ["config_invalid_value board.columns[0].title"]],
    ["long title", board({ columns: [{ id: "a", title: "x".repeat(81) }] }), ["config_invalid_value board.columns[0].title"]],
    ["long label", board({ columns: [{ id: "a", title: "A", label: "x".repeat(51) }] }), ["config_invalid_value board.columns[0].label"]],
    ["empty label", board({ columns: [{ id: "a", title: "A", label: "" }] }), ["config_invalid_value board.columns[0].label"]],
    ["label with a line break", board({ columns: [{ id: "a", title: "A", label: "a\nb" }] }), ["config_invalid_value board.columns[0].label"]],
    ["closes not a boolean", board({ columns: [{ id: "a", title: "A", closes: "yes" }] }), ["config_invalid_value board.columns[0].closes"]],
    ["unknown column field", board({ columns: [{ id: "a", title: "A", color: "red" }] }), ["config_unknown_field board.columns[0].color"]],
    ["unknown board field", board({ swimlanes: true }), ["config_unknown_field board.swimlanes"]],
    ["unknown filter field", board({ filter: { assignee: "me" } }), ["config_unknown_field board.filter.assignee"]],
    ["too many filter labels", board({ filter: { labels: Array.from({ length: 21 }, (_, i) => `l${i}`) } }), ["config_invalid_value board.filter.labels"]],
    ["bad filter label", board({ filter: { labels: [""] } }), ["config_invalid_value board.filter.labels[0]"]],
    ["empty milestone", board({ filter: { milestone: "" } }), ["config_invalid_value board.filter.milestone"]],
    ["long milestone", board({ filter: { milestone: "x".repeat(256) } }), ["config_invalid_value board.filter.milestone"]],
    ["planning shows nothing", { ...base, planning: { milestones: false, releases: false } }, ["config_invalid_value planning"]],
    ["unknown view", { ...base, planning: { view: "gantt" } }, ["config_invalid_value planning.view"]],
    ["planning not a mapping", { ...base, planning: true }, ["config_invalid_value planning"]],
    ["unknown planning field", { ...base, planning: { weeks: 2 } }, ["config_unknown_field planning.weeks"]],
    ["unknown root field", { ...base, summary: {} }, ["config_unknown_field summary"]],
  ])("rejects %s", (_, config, expected) => {
    expect(issues(config)).toEqual(expected);
  });

  it("accepts edge values of the filter", () => {
    expect(issues(board({ filter: { labels: Array.from({ length: 20 }, (_, i) => `l${i}`), milestone: "x".repeat(255) } }))).toEqual([]);
  });
});

describe("version 1 next to version 2", () => {
  it("keeps version 1 unchanged and without board or planning", () => {
    const v1 = { ...base, version: 1 };
    expect(Config.parse(v1)).toEqual({ ...v1, sources: {} });
    expect(issues({ ...v1, board: { columns } })).toEqual(["config_unknown_field board"]);
    expect(issues({ ...v1, planning: {} })).toEqual(["config_unknown_field planning"]);
  });
});
