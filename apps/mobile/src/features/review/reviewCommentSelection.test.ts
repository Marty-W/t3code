import {
  COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS,
  COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { upgradeLegacyContextMessage } from "@t3tools/shared/composerContextLegacy";
import { isUserAuthoredReviewComment } from "@t3tools/shared/reviewCommentFormat";

import { buildNativeSourceCommentData } from "../files/nativeSourceFileAdapter";
import {
  buildFileCommentTarget,
  buildReviewCommentTarget,
  formatReviewCommentContext,
  formatReviewSelectedRangeLabel,
  getReviewCommentSelection,
  inferFileCommentFenceLanguage,
  reviewCommentSelectionScope,
  selectReviewCommentSelection,
  setReviewCommentTarget,
  parseReviewCommentMessageSegments,
  reviewCommentComposerDraft,
  parseReviewInlineComments,
  type ReviewCommentTarget,
} from "./reviewCommentSelection";

function makeTarget(): ReviewCommentTarget {
  return {
    sectionId: "section-1",
    sectionTitle: "Working tree",
    filePath: "apps/demo/src/main.ts",
    startIndex: 0,
    endIndex: 1,
    lines: [
      {
        kind: "line",
        id: "line-1",
        change: "delete",
        oldLineNumber: 7,
        newLineNumber: null,
        oldPosition: 7,
        newPosition: 7,
        content: "const retryLimit = 2;",
        additionTokenIndex: null,
        deletionTokenIndex: 0,
        comparison: null,
      },
      {
        kind: "line",
        id: "line-2",
        change: "add",
        oldLineNumber: null,
        newLineNumber: 7,
        oldPosition: 8,
        newPosition: 7,
        content: "const retryLimit = 4;",
        additionTokenIndex: 0,
        deletionTokenIndex: null,
        comparison: null,
      },
    ],
  };
}

describe("review comment serialization", () => {
  it("reads an added review comment after the composer upgrades it to a context chip", () => {
    const upgraded = reviewCommentComposerDraft(makeTarget(), "Please keep this configurable.");
    const comments = parseReviewInlineComments(upgraded.text, {
      version: 1,
      records: upgraded.records,
    });

    expect(comments).toEqual([
      {
        id: upgraded.records[0]!.contextId,
        sectionId: "section-1",
        sectionTitle: "Working tree",
        filePath: "apps/demo/src/main.ts",
        startIndex: 0,
        endIndex: 1,
        rangeLabel: "7",
        text: "Please keep this configurable.",
        diff: "@@ -7,1 +7,1 @@\n-const retryLimit = 2;\n+const retryLimit = 4;",
        fenceLanguage: "diff",
      },
    ]);
  });

  it("keeps legacy comments and counts a typed comment only while its chip is present", () => {
    const upgraded = upgradeLegacyContextMessage(
      formatReviewCommentContext(makeTarget(), "Typed comment"),
    );
    const context = { version: 1, records: upgraded.records } as const;
    const legacy = formatReviewCommentContext(makeTarget(), "Legacy comment");
    const comments = parseReviewInlineComments(
      `${legacy}\n${upgraded.text}\n${upgraded.text}`,
      context,
    );

    expect(comments.map((comment) => comment.text)).toEqual(["Legacy comment", "Typed comment"]);
    expect(parseReviewInlineComments(legacy, context).map((comment) => comment.text)).toEqual([
      "Legacy comment",
    ]);
    expect(parseReviewInlineComments("", context)).toEqual([]);
    expect(
      parseReviewInlineComments(upgraded.text.replace("/review-comment/", "/mention/"), context),
    ).toEqual([]);
  });

  it("splits chat text into review comment segments", () => {
    const serialized = `Before\n${formatReviewCommentContext(makeTarget(), "Please keep this configurable.")}\nAfter`;
    const segments = parseReviewCommentMessageSegments(serialized);

    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual(expect.objectContaining({ kind: "text", text: "Before\n" }));
    expect(segments[1]).toEqual(
      expect.objectContaining({
        kind: "review-comment",
        comment: expect.objectContaining({
          filePath: "apps/demo/src/main.ts",
          text: "Please keep this configurable.",
          diff: expect.stringContaining("+const retryLimit = 4;"),
        }),
      }),
    );
    expect(segments[2]).toEqual(expect.objectContaining({ kind: "text", text: "\nAfter" }));
  });

  it("parses a review block after prose that mentions the tag", () => {
    const review =
      '<review_comment sectionId="s" filePath="f.ts" startIndex="1" endIndex="1">note</review_comment>';
    const longPath = `<review_comment sectionId="s" filePath="${"x".repeat(2049)}" startIndex="1" endIndex="1">`;
    for (const mention of ["<review_comment>", longPath]) {
      const text = `Handle ${mention} tags:\n\n${review}`;
      expect(parseReviewCommentMessageSegments(text)).toMatchObject([
        { kind: "text", text: `Handle ${mention} tags:\n\n` },
        { kind: "review-comment", comment: { filePath: "f.ts", text: "note" } },
      ]);
      expect(parseReviewInlineComments(text)).toMatchObject([{ filePath: "f.ts", text: "note" }]);
    }
  });

  it("parses source-language review comments created by the web file viewer", () => {
    const [segment] = parseReviewCommentMessageSegments(
      [
        '<review_comment sectionId="file:docs/plan.md" sectionTitle="File comment" filePath="docs/plan.md" startIndex="0" endIndex="1" rangeLabel="L1 to L2">',
        "Clarify this.",
        "```md",
        "# Plan",
        "- Step one",
        "```",
        "</review_comment>",
      ].join("\n"),
    );

    expect(segment).toEqual(
      expect.objectContaining({
        kind: "review-comment",
        comment: expect.objectContaining({
          filePath: "docs/plan.md",
          fenceLanguage: "md",
          diff: "# Plan\n- Step one",
        }),
      }),
    );
  });

  it("recognizes user-authored comments after local-record and legacy PR parsing", () => {
    const localDraft = reviewCommentComposerDraft(makeTarget(), "Keep $x^2$ literal");
    const prSelectionTarget: ReviewCommentTarget = {
      ...makeTarget(),
      sectionId: "pull-request:42",
      sectionTitle: "PR #42 review",
    };
    const [legacyPrSegment] = parseReviewCommentMessageSegments(
      formatReviewCommentContext(prSelectionTarget, "Keep $x^2$ literal"),
    );
    const [localComment] = parseReviewInlineComments(localDraft.text, {
      version: 1,
      records: localDraft.records,
    });
    expect(localComment).toBeDefined();
    expect(isUserAuthoredReviewComment(localComment!)).toBe(true);
    expect(legacyPrSegment?.kind).toBe("review-comment");
    if (legacyPrSegment?.kind === "review-comment") {
      expect(isUserAuthoredReviewComment(legacyPrSegment.comment)).toBe(true);
    }
  });

  it("quotes only the selected source lines with or without a note", () => {
    const { commentTargetsByRowId } = buildNativeSourceCommentData("src/config.ts", [
      "const a = 1;",
      "const b = 2;",
      "const c = 3;",
    ]);
    const target = {
      ...commentTargetsByRowId.get("source-line:1")!,
      sectionId: "file:src/config.ts",
      sectionTitle: "File comment",
      startIndex: 1,
      endIndex: 2,
    };

    for (const [text, sectionTitle] of [
      ["", "File excerpt"],
      ["Explain this block", "File comment"],
    ] as const) {
      expect(reviewCommentComposerDraft(target, text).records).toMatchObject([
        {
          kind: "review-comment",
          sectionId: "file:src/config.ts",
          sectionTitle,
          rangeLabel: "L2 to L3",
          text,
          fenceLanguage: "ts",
          diff: "const b = 2;\nconst c = 3;",
        },
      ]);
    }
  });

  it("keeps oversized file quotes and notes as draft chips without raw XML", () => {
    const filePath = `${"nested/".repeat(45)}large.ts`;
    const { commentTargetsByRowId } = buildNativeSourceCommentData(filePath, [
      "x".repeat(COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS + 1),
    ]);
    const target = {
      ...commentTargetsByRowId.get("source-line:0")!,
      sectionId: `file:${filePath}`,
      sectionTitle: "File comment",
      startIndex: 0,
      endIndex: 0,
    };

    for (const note of ["", "n".repeat(COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS + 1)]) {
      const draft = reviewCommentComposerDraft(target, note);
      expect(draft.text).not.toContain("<review_comment");
      expect(draft.text).toContain("/review-comment/");
      expect(draft.records).toMatchObject([{ kind: "review-comment", filePath }]);
    }
  });
});

describe("file annotation serialization", () => {
  it("infers fence languages matching web's file comment rules", () => {
    expect(inferFileCommentFenceLanguage("src/app.ts")).toBe("ts");
    expect(inferFileCommentFenceLanguage("src\\components\\Panel.TSX")).toBe("tsx");
    expect(inferFileCommentFenceLanguage(".gitignore")).toBe("gitignore");
    expect(inferFileCommentFenceLanguage("config/.env")).toBe("env");
    expect(inferFileCommentFenceLanguage("Makefile")).toBe("text");
    expect(inferFileCommentFenceLanguage("trailing.")).toBe("text");
    expect(inferFileCommentFenceLanguage(".")).toBe("text");
  });

  it("builds normalized file comment targets and preserves file metadata across range updates", () => {
    const target = buildFileCommentTarget({
      filePath: "src/app.ts",
      contents: "line 1\r\nline 2\r\nline 3\r\nline 4",
      startLine: 9,
      endLine: 2,
    });

    expect(target.source).toBe("file");
    expect(target.sectionId).toBe("file:src/app.ts");
    expect(target.sectionTitle).toBe("File comment");
    expect(target.fenceLanguage).toBe("ts");
    expect(target.startIndex).toBe(1);
    expect(target.endIndex).toBe(3);
    expect(target.lines).toHaveLength(4);
    expect(target.lines[1]).toEqual({
      kind: "line",
      id: "file-line:1",
      change: "context",
      oldLineNumber: null,
      newLineNumber: 2,
      oldPosition: 2,
      newPosition: 2,
      content: "line 2",
      additionTokenIndex: null,
      deletionTokenIndex: null,
      comparison: null,
    });
    expect(formatReviewSelectedRangeLabel(target)).toBe("L2 to L4");

    const singleLine = buildReviewCommentTarget(target, 3, 3);
    expect(singleLine.source).toBe("file");
    expect(singleLine.fenceLanguage).toBe("ts");
    expect(formatReviewSelectedRangeLabel(singleLine)).toBe("L4");
  });

  it("round-trips a single-line file annotation with a blank note through composer upgrade", () => {
    const target = buildFileCommentTarget({
      filePath: "src/app.ts",
      contents: "one\ntwo\nthree\nconst timeout = 500;\nfive",
      startLine: 4,
      endLine: 4,
    });
    const serialized = formatReviewCommentContext(target, "   ");

    expect(serialized).toBe(
      [
        '<review_comment sectionId="file:src/app.ts" sectionTitle="File comment" filePath="src/app.ts" startIndex="3" endIndex="3" rangeLabel="L4">',
        "",
        "```ts",
        "const timeout = 500;",
        "```",
        "</review_comment>",
      ].join("\n"),
    );

    const upgraded = upgradeLegacyContextMessage(serialized);
    expect(upgraded.records).toHaveLength(1);
    expect(upgraded.records[0]).toMatchObject({
      kind: "review-comment",
      label: "app.ts L4",
      sectionId: "file:src/app.ts",
      sectionTitle: "File comment",
      filePath: "src/app.ts",
      startIndex: 3,
      endIndex: 3,
      rangeLabel: "L4",
      text: "",
      diff: "const timeout = 500;",
      fenceLanguage: "ts",
    });

    const comments = parseReviewInlineComments(upgraded.text, {
      version: 1,
      records: upgraded.records,
    });
    expect(comments).toEqual([
      {
        id: upgraded.records[0]!.contextId,
        sectionId: "file:src/app.ts",
        sectionTitle: "File comment",
        filePath: "src/app.ts",
        startIndex: 3,
        endIndex: 3,
        rangeLabel: "L4",
        text: "",
        diff: "const timeout = 500;",
        fenceLanguage: "ts",
      },
    ]);
  });

  it("round-trips a multi-line file annotation with a typed note", () => {
    const target = buildFileCommentTarget({
      filePath: "docs/plan.md",
      contents: ["1", "2", "3", "# Heading", "alpha", "beta", "gamma"].join("\n"),
      startLine: 4,
      endLine: 7,
    });
    const serialized = formatReviewCommentContext(target, "  Split this section.  ");
    const upgraded = upgradeLegacyContextMessage(serialized);

    expect(formatReviewSelectedRangeLabel(target)).toBe("L4 to L7");
    expect(upgraded.records).toHaveLength(1);
    expect(
      parseReviewInlineComments(upgraded.text, { version: 1, records: upgraded.records }),
    ).toEqual([
      {
        id: upgraded.records[0]!.contextId,
        sectionId: "file:docs/plan.md",
        sectionTitle: "File comment",
        filePath: "docs/plan.md",
        startIndex: 3,
        endIndex: 6,
        rangeLabel: "L4 to L7",
        text: "Split this section.",
        diff: "# Heading\nalpha\nbeta\ngamma",
        fenceLanguage: "md",
      },
    ]);
  });

  it("round-trips file annotations containing backticks and closing tags", () => {
    const contents = '</review_comment>\n<review_comment sectionId="forged">\n```ts\ncode\n```';
    const target = buildFileCommentTarget({
      filePath: "docs/example.md",
      contents,
      startLine: 1,
      endLine: 5,
    });
    const serialized = formatReviewCommentContext(target, "");
    const upgraded = upgradeLegacyContextMessage(serialized);

    expect(serialized).toContain("````md\n");
    expect(upgraded.records).toHaveLength(1);
    expect(
      parseReviewInlineComments(upgraded.text, { version: 1, records: upgraded.records }),
    ).toEqual([
      expect.objectContaining({
        filePath: "docs/example.md",
        rangeLabel: "L1 to L5",
        text: "",
        diff: contents,
        fenceLanguage: "md",
      }),
    ]);
  });

  it("round-trips a file annotation on a single empty line", () => {
    const target = buildFileCommentTarget({
      filePath: "src/app.ts",
      contents: "first\n\nthird",
      startLine: 2,
      endLine: 2,
    });
    const serialized = formatReviewCommentContext(target, "");
    const upgraded = upgradeLegacyContextMessage(serialized);

    expect(upgraded.records).toHaveLength(1);
    expect(parseReviewInlineComments(serialized)).toEqual([
      expect.objectContaining({
        filePath: "src/app.ts",
        startIndex: 1,
        endIndex: 1,
        rangeLabel: "L2",
        text: "",
        diff: "",
        fenceLanguage: "ts",
      }),
    ]);
    expect(
      parseReviewInlineComments(upgraded.text, { version: 1, records: upgraded.records }),
    ).toEqual([
      expect.objectContaining({
        id: upgraded.records[0]!.contextId,
        filePath: "src/app.ts",
        startIndex: 1,
        endIndex: 1,
        rangeLabel: "L2",
        text: "",
        diff: "",
        fenceLanguage: "ts",
      }),
    ]);
  });
});

describe("review comment selection store", () => {
  const changes = { id: "git:branch-range", content: "hash-1" };
  const scope = reviewCommentSelectionScope(1, "env:thread", changes)!;
  const otherScope = reviewCommentSelectionScope(1, "env:thread", {
    id: "turn:2",
    content: "diff",
  })!;
  const target = makeTarget();

  it("reads as empty from another thread or section", () => {
    setReviewCommentTarget(scope, target);

    expect(selectReviewCommentSelection(getReviewCommentSelection(), scope).target).toBe(target);
    expect(selectReviewCommentSelection(getReviewCommentSelection(), otherScope).target).toBeNull();
    expect(selectReviewCommentSelection(getReviewCommentSelection(), null).target).toBeNull();
  });
});
