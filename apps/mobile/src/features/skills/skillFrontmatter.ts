import { fromYaml } from "@t3tools/shared/schemaYaml";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { ParsedSkillFrontmatter } from "./skillTypes";

export type { ParsedSkillFrontmatter } from "./skillTypes";

const decodeHeader = Schema.decodeUnknownOption(
  fromYaml(
    Schema.Struct({
      name: Schema.optional(Schema.String),
      description: Schema.optional(Schema.String),
      "disable-model-invocation": Schema.optional(Schema.Boolean),
      "user-invocable": Schema.optional(Schema.Boolean),
    }),
  ),
);

export function utf8ByteLength(value: string) {
  let bytes = 0;
  for (const character of value) {
    const point = character.codePointAt(0)!;
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export function parseSkillFrontmatter(markdown: string): ParsedSkillFrontmatter {
  const block = /^\uFEFF?---[ \t]*\r?\n((?:.*\r?\n)*?)---[ \t]*(?:\r?\n|$)/.exec(markdown);
  const fields = block ? Option.getOrUndefined(decodeHeader(block[1])) : undefined;
  const description = fields?.description?.trim().replace(/\s+/g, " ") ?? "";
  return {
    name: fields?.name?.trim() || null,
    description,
    invoke: fields?.["disable-model-invocation"] ? "typed" : "auto",
    userInvocable: fields?.["user-invocable"] !== false,
    descBytes: utf8ByteLength(description),
    body: block ? markdown.slice(block[0].length) : markdown,
  };
}
