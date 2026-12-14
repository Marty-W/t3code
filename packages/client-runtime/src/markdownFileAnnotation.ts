import { maskMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import type { Code, Root, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

const MAX_ANNOTATION_MATCHES = 20;
const MAX_PREVIEW_LENGTH = 120;
const FENCE_OPEN_AT_COLUMN = /^ {0,3}(?:`{3,}|~{3,})/;

const markdownParser = unified().use(remarkParse).use(remarkGfm).freeze();

type MarkdownAstNode = Root | RootContent;

const INLINE_CONTAINER_TYPES = new Set([
  "paragraph",
  "heading",
  "link",
  "linkReference",
  "emphasis",
  "strong",
  "delete",
  "tableCell",
]);

const SKIPPED_NODE_TYPES = new Set(["definition", "image", "imageReference", "thematicBreak"]);

const GITHUB_ALERT_TAG = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?=\r?\n|\s|$)/i;
const FOOTNOTE_BACKREF = /\u21a9(?:\ufe0e|\ufe0f)?(?:\d+)?/g;
const HTML_MARKUP = /<!--[\s\S]*?-->|<[^>]+>/g;

function stripHtmlTagsPreservingLines(raw: string): string {
  return raw.replace(HTML_MARKUP, (segment) => segment.replace(/[^\r\n]/g, " "));
}

function titleCaseAlertKind(kind: string): string {
  return kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase();
}

export interface MarkdownFileAnnotationMatch {
  readonly startLine: number;
  readonly endLine: number;
  readonly preview: string;
}

interface NormalizedTextStream {
  readonly text: string;
  readonly charLines: ReadonlyArray<number>;
}

type StreamSearchResult =
  | { readonly kind: "too-many" }
  | {
      readonly kind: "matches";
      readonly ranges: ReadonlyArray<{
        readonly localStartLine: number;
        readonly localEndLine: number;
      }>;
    };

export function computeMarkdownChunkStartLines(
  chunks: ReadonlyArray<{ readonly lines: number }>,
): ReadonlyArray<number> {
  const startLines: number[] = [];
  let currentLine = 1;
  for (const chunk of chunks) {
    startLines.push(currentLine);
    currentLine += chunk.lines;
  }
  return startLines;
}

function createStreamBuilder() {
  const chars: string[] = [];
  const charLines: number[] = [];

  const appendSpace = (line: number) => {
    if (chars.length > 0 && chars[chars.length - 1] !== " ") {
      chars.push(" ");
      charLines.push(line);
    }
  };

  const appendText = (value: string, startLine: number) => {
    let currentLine = startLine;
    for (let index = 0; index < value.length; index += 1) {
      const char = value[index]!;
      if (char === "\r" || char === "\n") {
        appendSpace(currentLine);
        if (char === "\r" && value[index + 1] === "\n") {
          index += 1;
        }
        currentLine += 1;
        continue;
      }
      if (/\s/.test(char)) {
        appendSpace(currentLine);
        continue;
      }
      chars.push(char);
      charLines.push(currentLine);
    }
  };

  const build = (): NormalizedTextStream => {
    if (chars.length > 0 && chars[chars.length - 1] === " ") {
      chars.pop();
      charLines.pop();
    }
    return {
      text: chars.join(""),
      charLines,
    };
  };

  return { appendSpace, appendText, build };
}

function codeBlockStartLine(node: Code, rawLines: ReadonlyArray<string>): number {
  const startLine = node.position?.start.line ?? 1;
  const endLine = node.position?.end.line ?? startLine;
  const startColumn = node.position?.start.column ?? 1;
  const openingLine = rawLines[startLine - 1] ?? "";
  const fromColumn = openingLine.slice(Math.max(0, startColumn - 1));
  return FENCE_OPEN_AT_COLUMN.test(fromColumn) ? Math.min(startLine + 1, endLine) : startLine;
}

function buildRenderedTextStream(
  source: string,
  rawLines: ReadonlyArray<string>,
  maxLineNumber: number,
  stripUnparsedEmphasis = false,
): NormalizedTextStream {
  const stream = createStreamBuilder();
  const footnoteNumbers = new Map<string, number>();

  const visit = (node: MarkdownAstNode, isAlertOpeningText = false) => {
    if (SKIPPED_NODE_TYPES.has(node.type)) {
      return;
    }
    const nodeStartLine = node.position?.start.line;
    if (nodeStartLine !== undefined && nodeStartLine > maxLineNumber) {
      return;
    }
    if (node.type === "break") {
      stream.appendSpace(nodeStartLine ?? 1);
      return;
    }
    if (node.type === "html") {
      stream.appendText(stripHtmlTagsPreservingLines(node.value), nodeStartLine ?? 1);
      return;
    }
    if (node.type === "footnoteReference") {
      const id = node.identifier.toLowerCase();
      let number = footnoteNumbers.get(id);
      if (number === undefined) {
        number = footnoteNumbers.size + 1;
        footnoteNumbers.set(id, number);
      }
      stream.appendText(String(number), nodeStartLine ?? 1);
      return;
    }
    if (node.type === "text" || node.type === "inlineCode") {
      let value = node.value;
      if (isAlertOpeningText && node.type === "text") {
        value = value.replace(GITHUB_ALERT_TAG, (_, kind: string) => titleCaseAlertKind(kind));
      }
      if (stripUnparsedEmphasis && node.type === "text") {
        value = value.replace(/\*\*|__|~~/g, "");
      }
      stream.appendText(value, nodeStartLine ?? 1);
      return;
    }
    if (node.type === "code") {
      stream.appendText(node.value, codeBlockStartLine(node, rawLines));
      return;
    }
    if ("children" in node) {
      const inline = INLINE_CONTAINER_TYPES.has(node.type);
      const alertFirstParagraph =
        node.type === "blockquote" &&
        node.children[0]?.type === "paragraph" &&
        node.children[0].children[0]?.type === "text" &&
        GITHUB_ALERT_TAG.test(node.children[0].children[0].value);
      for (let index = 0; index < node.children.length; index += 1) {
        const child = node.children[index]!;
        if (alertFirstParagraph && index === 0 && child.type === "paragraph") {
          for (let childIndex = 0; childIndex < child.children.length; childIndex += 1) {
            visit(child.children[childIndex]!, childIndex === 0);
          }
        } else {
          visit(child, false);
        }
        if (!inline) {
          stream.appendSpace(child.position?.end.line ?? node.position?.end.line ?? 1);
        }
      }
    }
  };

  visit(markdownParser.parse(source));
  return stream.build();
}

function buildRawTextStream(source: string): NormalizedTextStream {
  const stream = createStreamBuilder();
  stream.appendText(source, 1);
  return stream.build();
}

function searchNormalizedStream(stream: NormalizedTextStream, query: string): StreamSearchResult {
  const ranges: Array<{ readonly localStartLine: number; readonly localEndLine: number }> = [];
  for (
    let index = stream.text.indexOf(query);
    index !== -1;
    index = stream.text.indexOf(query, index + 1)
  ) {
    if (ranges.length >= MAX_ANNOTATION_MATCHES) {
      return { kind: "too-many" };
    }
    const startLine = stream.charLines[index];
    const endLine = stream.charLines[index + query.length - 1];
    if (startLine !== undefined && endLine !== undefined) {
      ranges.push({ localStartLine: startLine, localEndLine: endLine });
    }
  }
  return { kind: "matches", ranges };
}

function buildMatchPreview(
  rawLines: ReadonlyArray<string>,
  localStartLine: number,
  localEndLine: number,
): string {
  const snippet = rawLines
    .slice(Math.max(0, localStartLine - 1), Math.max(localStartLine, localEndLine))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (snippet.length <= MAX_PREVIEW_LENGTH) {
    return snippet;
  }
  return `${snippet.slice(0, MAX_PREVIEW_LENGTH - 1).trimEnd()}…`;
}

export function findMarkdownFileAnnotationMatches(
  chunkText: string,
  chunkStartLine: number,
  selectedText: string,
  definitions = "",
): ReadonlyArray<MarkdownFileAnnotationMatch> {
  const query = selectedText.replace(FOOTNOTE_BACKREF, " ").trim().replace(/\s+/g, " ");
  if (query.length === 0) {
    return [];
  }

  const withoutBom = chunkText.startsWith("\uFEFF") ? chunkText.slice(1) : chunkText;
  const source = chunkStartLine === 1 ? maskMarkdownFrontmatter(withoutBom) : withoutBom;
  const rawLines = source.replace(/\r\n?/g, "\n").split("\n");
  const parseSource = definitions.length > 0 ? `${source}\n\n${definitions}` : source;

  const astResult = searchNormalizedStream(
    buildRenderedTextStream(parseSource, rawLines, rawLines.length),
    query,
  );
  if (astResult.kind === "too-many") {
    return [];
  }

  let resolvedResult: StreamSearchResult = astResult;
  if (resolvedResult.ranges.length === 0) {
    resolvedResult = searchNormalizedStream(
      buildRenderedTextStream(parseSource, rawLines, rawLines.length, true),
      query,
    );
    if (resolvedResult.kind === "too-many") {
      return [];
    }
  }
  if (resolvedResult.ranges.length === 0) {
    resolvedResult = searchNormalizedStream(buildRawTextStream(source), query);
    if (resolvedResult.kind === "too-many") {
      return [];
    }
  }

  const matches: MarkdownFileAnnotationMatch[] = [];
  const seenRanges = new Set<string>();
  for (const range of resolvedResult.ranges) {
    const startLine = chunkStartLine + range.localStartLine - 1;
    const endLine = chunkStartLine + range.localEndLine - 1;
    const key = `${startLine}:${endLine}`;
    if (seenRanges.has(key)) {
      continue;
    }
    seenRanges.add(key);
    matches.push({
      startLine,
      endLine,
      preview: buildMatchPreview(rawLines, range.localStartLine, range.localEndLine),
    });
  }

  return matches;
}
