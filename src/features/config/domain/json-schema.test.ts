import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { configJsonSchema } from "./json-schema";

const published = (version: 1 | 2) => join(process.cwd(), `public/schema/hub-v${version}.json`);
const render = (version: 1 | 2) => `${JSON.stringify(configJsonSchema(version), null, 2)}\n`;

type Node = { description?: string; examples?: unknown[]; properties?: Record<string, Node>; items?: Node; anyOf?: Node[]; oneOf?: Node[]; additionalProperties?: Node | boolean };

/** Every property, at any depth, with its path. */
function properties(node: Node, path = ""): [string, Node][] {
  const own = Object.entries(node.properties ?? {}).flatMap(([key, child]) => [[`${path}.${key}`, child] as [string, Node], ...properties(child, `${path}.${key}`)]);
  const nested = [node.items, ...(node.anyOf ?? []), ...(node.oneOf ?? []), typeof node.additionalProperties === "object" ? node.additionalProperties : undefined];
  return [...own, ...nested.flatMap((child) => (child ? properties(child, path) : []))];
}

describe("published JSON Schema", () => {
  // Regenerate with `npm run schema:generate`.
  it.each([1, 2] as const)("version %i is up to date with the Zod schema", (version) => {
    if (process.env.UPDATE_SCHEMA) writeFileSync(published(version), render(version));
    expect(readFileSync(published(version), "utf8")).toBe(render(version));
  });

  it("describes version 1 and forbids unknown fields", () => {
    const schema = configJsonSchema() as { $schema: string; title: string; additionalProperties: boolean; required: string[]; properties: Record<string, { const?: number }> };
    expect(schema.$schema).toContain("2020-12");
    expect(schema.title).toBe("Orrery .hub.yml, version 1");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(["version", "project", "pages"]);
    expect(schema.properties.version.const).toBe(1);
  });

  it("describes version 2 with optional board and planning blocks", () => {
    const schema = configJsonSchema(2) as { title: string; additionalProperties: boolean; required: string[]; properties: Record<string, { const?: number }> };
    expect(schema.title).toBe("Orrery .hub.yml, version 2");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(["version", "project", "pages"]);
    expect(schema.properties.version.const).toBe(2);
    expect(Object.keys(schema.properties)).toEqual(["version", "project", "sources", "pages", "board", "planning"]);
  });

  it("gives every board and planning field a description and an example", () => {
    const fields = properties(configJsonSchema(2) as Node).filter(([path]) => /^\.(board|planning)/.test(path));
    expect(fields.length).toBeGreaterThan(10);
    for (const [path, node] of fields) {
      expect(node.description, path).toBeTruthy();
      expect(node.examples?.length, path).toBe(1);
    }
  });
});
