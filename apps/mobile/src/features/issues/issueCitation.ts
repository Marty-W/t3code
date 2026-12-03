export type IssueCitationSource =
  | { readonly kind: "description" }
  | { readonly kind: "comment"; readonly author: string | null };

export interface IssueCitationDraft {
  readonly text: string;
  readonly source: IssueCitationSource;
}

export interface IssueCitationThreadTarget {
  readonly id: string;
  readonly title: string;
  readonly isSource: boolean;
}

export function normalizeIssueCitedText(text: string): string | null {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  return normalized.length > 0 ? normalized : null;
}

function blockquoteLines(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.length > 0 ? `> ${line}` : ">"))
    .join("\n");
}

export function formatIssueCommentQuote(input: {
  readonly text: string;
  readonly note?: string;
}): string {
  const quoted = blockquoteLines(input.text);
  const note = input.note?.trim() ?? "";
  return note.length > 0 ? `${quoted}\n\n${note}` : `${quoted}\n\n`;
}

export function formatIssueThreadQuote(input: {
  readonly displayKey: string;
  readonly text: string;
  readonly source: IssueCitationSource;
  readonly note?: string;
}): string {
  const header =
    input.source.kind === "comment"
      ? input.source.author
        ? `In \`${input.displayKey}\` (comment by ${input.source.author}):`
        : `In \`${input.displayKey}\` (comment):`
      : `In \`${input.displayKey}\`:`;
  const quoted = blockquoteLines(input.text);
  const note = input.note?.trim() ?? "";
  return note.length > 0 ? `${header}\n${quoted}\n\n${note}` : `${header}\n${quoted}\n\n`;
}

export function mergeQuotedTextIntoDraft(existing: string, quote: string): string {
  if (existing.trim().length === 0) return quote;
  return `${existing.replace(/\s+$/, "")}\n\n${quote}`;
}

export function dedupeIssueCitationThreads(
  sourceThread: { readonly id: string; readonly title: string } | null,
  linkedThreads: ReadonlyArray<{ readonly id: string; readonly title: string }>,
): ReadonlyArray<IssueCitationThreadTarget> {
  const result: IssueCitationThreadTarget[] = [];
  const seen = new Set<string>();
  if (sourceThread) {
    seen.add(sourceThread.id);
    result.push({ id: sourceThread.id, title: sourceThread.title, isSource: true });
  }
  for (const thread of linkedThreads) {
    if (seen.has(thread.id)) continue;
    seen.add(thread.id);
    result.push({ id: thread.id, title: thread.title, isSource: false });
  }
  return result;
}
