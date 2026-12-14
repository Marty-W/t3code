import { describe, expect, it } from "vite-plus/test";

import {
  dedupeIssueCitationThreads,
  formatIssueCommentQuote,
  formatIssueThreadQuote,
  mergeQuotedTextIntoDraft,
  normalizeIssueCitedText,
} from "./issueCitation.ts";

describe("issue citation helpers", () => {
  it("normalizes line endings and drops blank selections", () => {
    expect(normalizeIssueCitedText("   \r\n\t  ")).toBeNull();
    expect(normalizeIssueCitedText("  line 1\r\nline 2\rline 3  ")).toBe("line 1\nline 2\nline 3");
  });

  it("formats multiline blockquotes for issue comments with and without a note", () => {
    expect(formatIssueCommentQuote({ text: "first\n\nsecond" })).toBe("> first\n>\n> second\n\n");
    expect(formatIssueCommentQuote({ text: "first", note: "   " })).toBe("> first\n\n");
    expect(formatIssueCommentQuote({ text: "first", note: "  Please clarify  " })).toBe(
      "> first\n\nPlease clarify",
    );
  });

  it("formats thread quotes for description and comments with or without author and note", () => {
    expect(
      formatIssueThreadQuote({
        displayKey: "VIB-1742",
        text: "Keep description verbatim",
        source: { kind: "description" },
      }),
    ).toBe("In `VIB-1742`:\n> Keep description verbatim\n\n");

    expect(
      formatIssueThreadQuote({
        displayKey: "VIB-1742",
        text: "Keep description verbatim",
        source: { kind: "description" },
        note: "Adjust this acceptance criterion",
      }),
    ).toBe("In `VIB-1742`:\n> Keep description verbatim\n\nAdjust this acceptance criterion");

    expect(
      formatIssueThreadQuote({
        displayKey: "VIB-1742",
        text: "Ship on thebox",
        source: { kind: "comment", author: "Martin Weber" },
      }),
    ).toBe("In `VIB-1742` (comment by Martin Weber):\n> Ship on thebox\n\n");

    expect(
      formatIssueThreadQuote({
        displayKey: "VIB-1742",
        text: "Ship on thebox",
        source: { kind: "comment", author: null },
        note: "Double check target host",
      }),
    ).toBe("In `VIB-1742` (comment):\n> Ship on thebox\n\nDouble check target host");
  });

  it("merges quotes cleanly into empty, blank, and existing drafts", () => {
    expect(mergeQuotedTextIntoDraft("", "> quoted\n\n")).toBe("> quoted\n\n");
    expect(mergeQuotedTextIntoDraft("  \n\t ", "> quoted\n\n")).toBe("> quoted\n\n");
    expect(mergeQuotedTextIntoDraft("Existing note   \n", "> quoted\n\n")).toBe(
      "Existing note\n\n> quoted\n\n",
    );
  });

  it("puts the source thread first and deduplicates linked threads", () => {
    expect(
      dedupeIssueCitationThreads({ id: "t1", title: "Current work" }, [
        { id: "t2", title: "Other linked" },
        { id: "t1", title: "Current work" },
        { id: "t3", title: "Third linked" },
        { id: "t2", title: "Duplicate linked" },
      ]),
    ).toEqual([
      { id: "t1", title: "Current work", isSource: true },
      { id: "t2", title: "Other linked", isSource: false },
      { id: "t3", title: "Third linked", isSource: false },
    ]);

    expect(
      dedupeIssueCitationThreads(null, [
        { id: "t2", title: "Other linked" },
        { id: "t2", title: "Other linked" },
      ]),
    ).toEqual([{ id: "t2", title: "Other linked", isSource: false }]);
  });
});
