import { z } from "zod";
import { ConfigV1 } from "./schema-v1";
import { ConfigV2 } from "./schema-v2";

/** The JSON Schema of a `.hub.yml` version, as published at `public/schema/hub-v<version>.json` for editor autocompletion. */
export const configJsonSchema = (version: 1 | 2 = 1): Record<string, unknown> => ({
  ...z.toJSONSchema(version === 1 ? ConfigV1 : ConfigV2, { io: "input", target: "draft-2020-12" }),
  title: `Orrery .hub.yml, version ${version}`,
  description: "Dashboard description of a repository. Every field has a description and an example.",
});
