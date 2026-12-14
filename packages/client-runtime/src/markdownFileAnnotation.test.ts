import { splitMarkdown } from "@t3tools/shared/markdownChunks";
import { maskMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import { describe, expect, it } from "vite-plus/test";

import {
  computeMarkdownChunkStartLines,
  findMarkdownFileAnnotationMatches,
} from "./markdownFileAnnotation.js";

describe("computeMarkdownChunkStartLines", () => {
  it("computes 1-based starting line offsets across chunks", () => {
    expect(computeMarkdownChunkStartLines([])).toEqual([]);
    expect(computeMarkdownChunkStartLines([{ lines: 12 }])).toEqual([1]);
    expect(computeMarkdownChunkStartLines([{ lines: 5 }, { lines: 8 }, { lines: 3 }])).toEqual([
      1, 6, 14,
    ]);
  });
});

describe("findMarkdownFileAnnotationMatches", () => {
  it("locates a single-line plain text passage", () => {
    const chunk = ["First line", "Second target line", "Third line"].join("\n");
    expect(findMarkdownFileAnnotationMatches(chunk, 1, "target line")).toEqual([
      { startLine: 2, endLine: 2, preview: "Second target line" },
    ]);
  });

  it("locates a multi-line passage with collapsed whitespace", () => {
    const chunk = [
      "Intro paragraph",
      "",
      "Alpha line begins here",
      "and continues on beta line",
      "before ending cleanly.",
    ].join("\n");

    expect(
      findMarkdownFileAnnotationMatches(chunk, 1, "begins here\n  and continues   on beta"),
    ).toEqual([
      {
        startLine: 3,
        endLine: 4,
        preview: "Alpha line begins here and continues on beta line",
      },
    ]);
  });

  it("maps inline Markdown formatting, headings, blockquotes, lists, and fenced code blocks to raw lines", () => {
    const chunk = [
      "# Project **Overview**",
      "",
      "Use `runCheck()` and see [the guide](https://example.com/guide) for details.",
      "",
      "> Quoted **wisdom** here",
      "",
      "- First list item with `inline` code",
      "- Second list item",
      "",
      "```ts",
      "const answer = 42;",
      "console.log(answer);",
      "```",
      "",
      "~~~sh",
      "echo 'hello from tilde fence'",
      "~~~",
    ].join("\n");

    expect(findMarkdownFileAnnotationMatches(chunk, 1, "Project Overview")).toEqual([
      { startLine: 1, endLine: 1, preview: "# Project **Overview**" },
    ]);
    expect(
      findMarkdownFileAnnotationMatches(chunk, 1, "Use runCheck() and see the guide for details."),
    ).toEqual([
      {
        startLine: 3,
        endLine: 3,
        preview: "Use `runCheck()` and see [the guide](https://example.com/guide) for details.",
      },
    ]);
    expect(findMarkdownFileAnnotationMatches(chunk, 1, "Quoted wisdom here")).toEqual([
      { startLine: 5, endLine: 5, preview: "> Quoted **wisdom** here" },
    ]);
    expect(findMarkdownFileAnnotationMatches(chunk, 1, "First list item with inline code")).toEqual(
      [{ startLine: 7, endLine: 7, preview: "- First list item with `inline` code" }],
    );
    expect(
      findMarkdownFileAnnotationMatches(chunk, 1, "const answer = 42;\nconsole.log(answer);"),
    ).toEqual([
      {
        startLine: 11,
        endLine: 12,
        preview: "const answer = 42; console.log(answer);",
      },
    ]);
    expect(findMarkdownFileAnnotationMatches(chunk, 1, "echo 'hello from tilde fence'")).toEqual([
      { startLine: 16, endLine: 16, preview: "echo 'hello from tilde fence'" },
    ]);
  });

  it("preserves exact raw file line numbers after masked or unmasked YAML frontmatter", () => {
    const rawMarkdown = [
      "---",
      "title: Architecture Notes",
      "status: draft",
      "---",
      "",
      "# Summary",
      "",
      "Frontmatter lines must keep exact offsets for draft notes.",
    ].join("\n");

    const masked = maskMarkdownFrontmatter(rawMarkdown);
    const { chunks: maskedChunks } = splitMarkdown(masked);
    const maskedStartLines = computeMarkdownChunkStartLines(maskedChunks);

    expect(
      findMarkdownFileAnnotationMatches(
        maskedChunks[0]!.text,
        maskedStartLines[0]!,
        "Frontmatter lines must keep exact offsets for draft notes.",
      ),
    ).toEqual([
      {
        startLine: 8,
        endLine: 8,
        preview: "Frontmatter lines must keep exact offsets for draft notes.",
      },
    ]);

    const { chunks: rawChunks } = splitMarkdown(rawMarkdown);
    const rawStartLines = computeMarkdownChunkStartLines(rawChunks);

    expect(
      findMarkdownFileAnnotationMatches(rawChunks[0]!.text, rawStartLines[0]!, "draft"),
    ).toEqual([
      {
        startLine: 8,
        endLine: 8,
        preview: "Frontmatter lines must keep exact offsets for draft notes.",
      },
    ]);
    expect(
      findMarkdownFileAnnotationMatches(
        rawChunks[0]!.text,
        rawStartLines[0]!,
        "Architecture Notes",
      ),
    ).toEqual([]);
  });

  it("maps matches in later chunks of a multi-chunk Markdown document", () => {
    const rawMarkdown = [
      "# Section One",
      "",
      "First section body with enough words to fill the first chunk cleanly.",
      "",
      "# Section Two",
      "",
      "Second section unique marker sentence.",
    ].join("\n");

    const { chunks } = splitMarkdown(rawMarkdown, 40);
    expect(chunks.length).toBeGreaterThan(1);

    const startLines = computeMarkdownChunkStartLines(chunks);
    const secondChunkIndex = chunks.findIndex((chunk) =>
      chunk.text.includes("Second section unique marker sentence."),
    );
    expect(secondChunkIndex).toBeGreaterThan(0);

    expect(
      findMarkdownFileAnnotationMatches(
        chunks[secondChunkIndex]!.text,
        startLines[secondChunkIndex]!,
        "Second section unique marker sentence.",
      ),
    ).toEqual([
      {
        startLine: 7,
        endLine: 7,
        preview: "Second section unique marker sentence.",
      },
    ]);
  });

  it("returns all duplicate matches on different lines in document order", () => {
    const chunk = [
      "Check retry policy early.",
      "Unrelated middle line.",
      "Verify retry policy before deploy.",
    ].join("\n");

    expect(findMarkdownFileAnnotationMatches(chunk, 10, "retry policy")).toEqual([
      { startLine: 10, endLine: 10, preview: "Check retry policy early." },
      { startLine: 12, endLine: 12, preview: "Verify retry policy before deploy." },
    ]);
  });

  it("deduplicates repeated occurrences that resolve to the same line range", () => {
    const chunk = "alpha then alpha again on one line";

    expect(findMarkdownFileAnnotationMatches(chunk, 4, "alpha")).toEqual([
      { startLine: 4, endLine: 4, preview: "alpha then alpha again on one line" },
    ]);
  });

  it("caps matches at 20 and returns empty when more than 20 occurrences exist", () => {
    const twentyLines = Array.from({ length: 20 }, (_, index) => `item ${index + 1} repeat`).join(
      "\n",
    );
    expect(findMarkdownFileAnnotationMatches(twentyLines, 1, "repeat")).toHaveLength(20);

    const twentyOneLines = Array.from(
      { length: 21 },
      (_, index) => `item ${index + 1} repeat`,
    ).join("\n");
    expect(findMarkdownFileAnnotationMatches(twentyOneLines, 1, "repeat")).toEqual([]);
  });

  it("resolves reference links using shared link definitions without matching definition lines", () => {
    const chunk = [
      "Intro line.",
      "[Read **the guide**][guide] now.",
      "Other line.",
      "Read the guide now.",
    ].join("\n");
    const definitions = "[guide]: https://example.com/guide";

    expect(findMarkdownFileAnnotationMatches(chunk, 6, "Read the guide now.", definitions)).toEqual(
      [
        { startLine: 7, endLine: 7, preview: "[Read **the guide**][guide] now." },
        { startLine: 9, endLine: 9, preview: "Read the guide now." },
      ],
    );
  });

  it("falls back to raw text matching for raw HTML and returns empty for unmatched or blank selections", () => {
    const chunk = ["<details><summary>Release checklist</summary>", "Body line", "</details>"].join(
      "\n",
    );

    expect(findMarkdownFileAnnotationMatches(chunk, 5, "Release checklist")).toEqual([
      { startLine: 5, endLine: 5, preview: "<details><summary>Release checklist</summary>" },
    ]);
    expect(findMarkdownFileAnnotationMatches(chunk, 5, "nonexistent passage")).toEqual([]);
    expect(findMarkdownFileAnnotationMatches(chunk, 5, "   \n\t  ")).toEqual([]);
  });

  it("includes HTML block text alongside prose when resolving duplicate passages", () => {
    const chunk = [
      "<p>Release checklist</p>",
      "",
      "See Release checklist below.",
      "",
      "<details open><summary>Notes</summary>",
      "Alpha appears inside details.",
      "</details>",
      "",
      "Alpha appears in prose.",
    ].join("\n");

    expect(findMarkdownFileAnnotationMatches(chunk, 1, "Release checklist")).toEqual([
      { startLine: 1, endLine: 1, preview: "<p>Release checklist</p>" },
      { startLine: 3, endLine: 3, preview: "See Release checklist below." },
    ]);
    expect(findMarkdownFileAnnotationMatches(chunk, 1, "Alpha")).toEqual([
      { startLine: 6, endLine: 6, preview: "Alpha appears inside details." },
      { startLine: 9, endLine: 9, preview: "Alpha appears in prose." },
    ]);
  });

  it("resolves GFM footnote references, footnote backref arrows, GitHub alerts, and CJK emphasis", () => {
    const doc = [
      "Deploy carefully[^1] before Friday.",
      "",
      "[^1]: See the runbook.",
      "",
      "> [!NOTE]",
      "> Remember the backups.",
      "",
      "前文**文本。**后续内容",
    ].join("\n");

    expect(findMarkdownFileAnnotationMatches(doc, 1, "Deploy carefully1 before Friday.")).toEqual([
      { startLine: 1, endLine: 1, preview: "Deploy carefully[^1] before Friday." },
    ]);
    expect(findMarkdownFileAnnotationMatches(doc, 1, "See the runbook. ↩")).toEqual([
      { startLine: 3, endLine: 3, preview: "[^1]: See the runbook." },
    ]);
    expect(findMarkdownFileAnnotationMatches(doc, 1, "Note\n\nRemember the backups.")).toEqual([
      { startLine: 5, endLine: 6, preview: "> [!NOTE] > Remember the backups." },
    ]);
    expect(findMarkdownFileAnnotationMatches(doc, 1, "前文文本。后续内容")).toEqual([
      { startLine: 8, endLine: 8, preview: "前文**文本。**后续内容" },
    ]);
  });
});
