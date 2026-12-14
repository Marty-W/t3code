import { fromYaml } from "@t3tools/shared/schemaYaml";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { ParsedSkillFrontmatter } from "./skillTypes.ts";

export type { ParsedSkillFrontmatter } from "./skillTypes.ts";

const decodeHeader = Schema.decodeUnknownOption(
  fromYaml(Schema.Record(Schema.String, Schema.Unknown)),
);

function quoteColonPlainScalars(frontmatter: string): string {
  return frontmatter.replace(
    /^([\w-]+:[ \t]*)([^\r\n]*)/gm,
    (line, prefix: string, value: string) => {
      const comment = value.search(/[ \t]#/);
      let scalarEnd = comment === -1 ? value.length : comment;
      if (comment !== -1) {
        while (scalarEnd > 0 && (value[scalarEnd - 1] === " " || value[scalarEnd - 1] === "\t")) {
          scalarEnd -= 1;
        }
      }
      const scalar = value.slice(0, scalarEnd);
      if (!/:[ \t]/.test(scalar) || /^(?:["'[\]{}|>&*!#%@`]|[-?:](?:[ \t]|$))/.test(scalar)) {
        return line;
      }
      return `${prefix}${JSON.stringify(scalar)}${value.slice(scalarEnd)}`;
    },
  );
}

function parseYamlBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "yes" || normalized === "on") return true;
  if (normalized === "false" || normalized === "no" || normalized === "off") return false;
  return undefined;
}

export function utf8ByteLength(value: string) {
  let bytes = 0;
  for (const character of value) {
    const point = character.codePointAt(0)!;
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return bytes;
}

const FRONTMATTER_PATTERN = /^\uFEFF?---[ \t]*\r?\n((?:.*\r?\n)*?)---[ \t]*(?:\r?\n|$)/;

export function splitSkillFrontmatterRaw(markdown: string) {
  const block = FRONTMATTER_PATTERN.exec(markdown);
  return {
    rawFrontmatter: block ? block[0] : "",
    rawBody: block ? markdown.slice(block[0].length) : markdown,
  };
}

export function parseSkillFrontmatter(markdown: string): ParsedSkillFrontmatter {
  const block = FRONTMATTER_PATTERN.exec(markdown);
  const fields = block
    ? Option.getOrUndefined(decodeHeader(quoteColonPlainScalars(block[1] ?? "")))
    : undefined;
  const rawName = fields?.name;
  const rawDescription = fields?.description;
  const description =
    typeof rawDescription === "string" ? rawDescription.trim().replace(/\s+/g, " ") : "";
  return {
    name: typeof rawName === "string" ? rawName.trim() || null : null,
    description,
    invoke: parseYamlBoolean(fields?.["disable-model-invocation"]) === true ? "typed" : "auto",
    userInvocable: parseYamlBoolean(fields?.["user-invocable"]) !== false,
    descBytes: utf8ByteLength(description),
    body: block ? markdown.slice(block[0].length) : markdown,
  };
}
