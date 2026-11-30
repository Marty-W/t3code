import { useSyncExternalStore } from "react";
<<<<<<< HEAD
import { type OrchestrationMessageContext, ReviewCommentContextRecord } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { upgradeLegacyContextMessage } from "@t3tools/shared/composerContextLegacy";
=======
import {
  COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS,
  COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS,
  type ComposerContextId,
  type OrchestrationMessageContext,
  type ReviewCommentContextRecord,
} from "@t3tools/contracts";
>>>>>>> b543c802 (fix(mobile): address review findings for Android file annotations)
import {
  collectComposerContextReferences,
  formatComposerContextReference,
  replaceComposerContextReferences,
  sanitizeComposerContextLabel,
} from "@t3tools/shared/composerContextReferences";

import {
  buildReviewCommentContextRecord,
  formatReviewCommentContext as formatSharedReviewCommentContext,
  formatReviewSelectedRangeLabel as formatSharedReviewSelectedRangeLabel,
  getReviewUnifiedLineNumber,
  getSelectedReviewCommentLines,
  relocateReviewComment,
  type ReviewCommentTarget as SharedReviewCommentTarget,
} from "@t3tools/shared/reviewCommentFormat";

import type { ReviewRenderableFile, ReviewRenderableLineRow } from "./reviewModel";
import { msg } from "gt-react-native";
import { m, type MessageResolver } from "../../i18n/messages";

export { getReviewUnifiedLineNumber, getSelectedReviewCommentLines };

export type ReviewCommentTargetSource = "diff" | "file";

export interface ReviewCommentTarget extends SharedReviewCommentTarget<ReviewRenderableLineRow> {
  readonly source?: ReviewCommentTargetSource;
  readonly fenceLanguage?: string;
}

export interface ReviewInlineComment {
  readonly id: string;
  readonly sectionId: string;
  readonly sectionTitle: string;
  readonly filePath: string;
  readonly startIndex: number;
  readonly endIndex: number;
  readonly rangeLabel: string;
  readonly text: string;
  readonly diff: string;
  readonly fenceLanguage?: string;
}

export type ReviewCommentMessageSegment =
  | {
      readonly kind: "text";
      readonly id: string;
      readonly text: string;
    }
  | {
      readonly kind: "review-comment";
      readonly comment: ReviewInlineComment;
    };

/** The first line of a range picked with a long press, waiting for its other end. */
export interface PendingReviewCommentRange extends Pick<
  ReviewCommentTarget,
  "sectionId" | "sectionTitle" | "filePath" | "lines" | "source" | "fenceLanguage"
> {
  readonly lineIndex: number;
  readonly rowId: string;
}

/** The sheet, thread and section a selection was made in, and the diff it was made over. */
export interface ReviewCommentSelectionScope {
  readonly key: string;
  /** Compared by `===`: a git section's diff hash, or a turn's diff as answered. */
  readonly content: string | null;
}

export interface ReviewCommentSelection {
  readonly scope: ReviewCommentSelectionScope | null;
  readonly target: ReviewCommentTarget | null;
  readonly pending: PendingReviewCommentRange | null;
}

const EMPTY_SELECTION: ReviewCommentSelection = { scope: null, target: null, pending: null };
let selection = EMPTY_SELECTION;
const listeners = new Set<() => void>();
const REVIEW_COMMENT_OPENING_PATTERN = /<review_comment\b([^>]*)>/g;
const REVIEW_COMMENT_CLOSE = "</review_comment>";
// Mirrors `ReviewCommentContextRecord.filePath`; a longer path never upgrades anywhere.
const REVIEW_COMMENT_FILE_PATH_MAX_CHARS = 2_048;
// The value is optional so a name without one is consumed whole, not retried at each letter.
const REVIEW_COMMENT_ATTRIBUTE_PATTERN = /([a-zA-Z][a-zA-Z0-9_-]*)(?:="([^"]*)")?/g;
const REVIEW_COMMENT_FENCE_PATTERN = /(`{3,})([^\s`]*)[^\n]*\n([\s\S]*?)\n\1/g;

function setSelection(next: ReviewCommentSelection) {
  selection = next;
  listeners.forEach((listener) => listener());
}

function subscribeReviewCommentSelection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getReviewCommentSelection(): ReviewCommentSelection {
  return selection;
}

let lastReviewSheetId = 0;

/** A fresh id per mounted review sheet, so reopening the sheet starts without a selection. */
export function nextReviewSheetId(): number {
  lastReviewSheetId += 1;
  return lastReviewSheetId;
}

export function reviewCommentSelectionScope(
  sheetId: number,
  threadKey: string | null,
  section: { readonly id: string; readonly content: string | null } | null,
): ReviewCommentSelectionScope | null {
  return threadKey === null || section === null
    ? null
    : { key: JSON.stringify([sheetId, threadKey, section.id]), content: section.content };
}

function isSameScope(
  a: ReviewCommentSelectionScope | null,
  b: ReviewCommentSelectionScope | null,
): boolean {
  return a !== null && b !== null && a.key === b.key && a.content === b.content;
}

export function setReviewCommentTarget(
  scope: ReviewCommentSelectionScope,
  target: ReviewCommentTarget,
) {
  setSelection({ scope, target, pending: null });
}

/**
 * Keeps the pending range: when both ends are the same line the target is a single line, and
 * the range still waits for a different end.
 */
export function completeReviewCommentRange(
  scope: ReviewCommentSelectionScope,
  target: ReviewCommentTarget,
) {
  setSelection({
    scope,
    target,
    pending: isSameScope(selection.scope, scope) ? selection.pending : null,
  });
}

export function startReviewCommentRange(
  scope: ReviewCommentSelectionScope,
  pending: PendingReviewCommentRange,
) {
  setSelection({ scope, target: null, pending });
}

/** Selects an anchor line immediately as both the pending range start and active single-line target. */
export function selectReviewCommentAnchor(
  scope: ReviewCommentSelectionScope,
  pending: PendingReviewCommentRange,
  target: ReviewCommentTarget,
) {
  setSelection({ scope, target, pending });
}

export function clearReviewCommentTarget() {
  setSelection(EMPTY_SELECTION);
}

/** A selection made in another sheet, thread or section, or over another diff, reads as empty. */
export function selectReviewCommentSelection(
  current: ReviewCommentSelection,
  scope: ReviewCommentSelectionScope | null,
): ReviewCommentSelection {
  return isSameScope(current.scope, scope) ? current : EMPTY_SELECTION;
}

export function useReviewCommentSelection(
  scope: ReviewCommentSelectionScope | null,
): ReviewCommentSelection {
  return selectReviewCommentSelection(
    useSyncExternalStore(
      subscribeReviewCommentSelection,
      getReviewCommentSelection,
      getReviewCommentSelection,
    ),
    scope,
  );
}

export function useReviewCommentTarget(): ReviewCommentTarget | null {
  return useSyncExternalStore(
    subscribeReviewCommentSelection,
    getReviewCommentSelection,
    getReviewCommentSelection,
  ).target;
}

export function inferFileCommentFenceLanguage(filePath: string): string {
  const normalizedPath = filePath.replaceAll("\\", "/");
  const fileName = normalizedPath.slice(normalizedPath.lastIndexOf("/") + 1).toLowerCase();
  const extensionIndex = fileName.lastIndexOf(".");
  if (extensionIndex > 0 && extensionIndex < fileName.length - 1) {
    return fileName.slice(extensionIndex + 1);
  }
  if (fileName.startsWith(".") && fileName.length > 1) {
    return fileName.slice(1);
  }
  return "text";
}

export function buildFileCommentTarget(input: {
  readonly filePath: string;
  readonly contents: string;
  readonly startLine: number;
  readonly endLine: number;
}): ReviewCommentTarget {
  const rawLines = input.contents.replace(/\r\n?/g, "\n").split("\n");
  const maxLine = rawLines.length;
  const startLine = Math.min(maxLine, Math.max(1, Math.min(input.startLine, input.endLine)));
  const endLine = Math.min(maxLine, Math.max(startLine, Math.max(input.startLine, input.endLine)));
  const lines: ReviewRenderableLineRow[] = rawLines.map((content, index) => ({
    kind: "line",
    id: `file-line:${index}`,
    change: "context",
    oldLineNumber: null,
    newLineNumber: index + 1,
    oldPosition: index + 1,
    newPosition: index + 1,
    content,
    additionTokenIndex: null,
    deletionTokenIndex: null,
    comparison: null,
  }));

  return {
    source: "file",
    sectionId: `file:${input.filePath}`,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- stored in the review comment record sent to the agent
    sectionTitle: "File comment",
    filePath: input.filePath,
    lines,
    startIndex: startLine - 1,
    endIndex: endLine - 1,
    fenceLanguage: inferFileCommentFenceLanguage(input.filePath),
  };
}

export function buildReviewCommentTarget(
  target: Pick<
    ReviewCommentTarget,
    "sectionId" | "sectionTitle" | "filePath" | "lines" | "source" | "fenceLanguage"
  >,
  anchorIndex: number,
  lineIndex: number,
): ReviewCommentTarget {
  return {
    ...(target.source !== undefined ? { source: target.source } : {}),
    sectionId: target.sectionId,
    sectionTitle: target.sectionTitle,
    filePath: target.filePath,
    lines: target.lines,
    startIndex: Math.min(anchorIndex, lineIndex),
    endIndex: Math.max(anchorIndex, lineIndex),
    ...(target.fenceLanguage !== undefined ? { fenceLanguage: target.fenceLanguage } : {}),
  };
}

export function formatReviewSelectedRangeLabel(target: ReviewCommentTarget): string {
  if (target.source !== "file") {
    return formatSharedReviewSelectedRangeLabel(target);
  }

  const lines = getSelectedReviewCommentLines(target);
  const firstLine = lines[0]!;
  const lastLine = lines[lines.length - 1]!;
  const firstNumber = getReviewUnifiedLineNumber(firstLine);
  const lastNumber = getReviewUnifiedLineNumber(lastLine);

  if (firstNumber === null || lastNumber === null || firstNumber > lastNumber) {
    return lines.length === 1 ? "line" : `${lines.length} lines`;
  }

  return firstNumber === lastNumber ? `L${firstNumber}` : `L${firstNumber} to L${lastNumber}`;
}

function escapeReviewCommentAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
function unescapeReviewCommentAttribute(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function readReviewCommentAttributes(rawAttributes: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const match of rawAttributes.matchAll(REVIEW_COMMENT_ATTRIBUTE_PATTERN)) {
    if (match[2] !== undefined) attributes[match[1]!] = unescapeReviewCommentAttribute(match[2]);
  }
  return attributes;
}

function readNonNegativeInteger(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) {
    return null;
  }
  return Number(value);
}

function extractReviewCommentBody(rawBody: string): {
  text: string;
  language: string;
  contents: string;
} {
  const matches = Array.from(rawBody.matchAll(REVIEW_COMMENT_FENCE_PATTERN));
  const match = matches.at(-1);
  const fenceIndex = match?.index;
  return {
    text: rawBody.slice(0, fenceIndex ?? rawBody.length).trim(),
    language: match?.[2]?.trim() || "diff",
    contents: match?.[3] ?? "",
  };
}

/** A stored "12 to 18" range label in the UI language, as the web chip shows it. */
export function reviewCommentRangeText(rangeLabel: string, resolve: MessageResolver): string {
  const range = /^([+-]?L?\d+) to ([+-]?L?\d+)$/u.exec(rangeLabel);
  return range === null
    ? rangeLabel
    : resolve(
        msg({
          context: "a range of lines in a file or diff",
        })`${{ start: range[1]! }} to ${{ end: range[2]! }}`,
      );
}

const REVIEW_SECTION_TITLES: ReadonlyMap<string, string> = new Map([
  ["File comment", msg("File comment")],
  ["File excerpt", msg("File excerpt")],
  ["Review guide", msg("Review guide")],
]);

/** A stored review comment `sectionTitle` in the UI language; the record itself stays English. */
export function reviewCommentSectionText(sectionTitle: string, resolve: MessageResolver): string {
  const known = REVIEW_SECTION_TITLES.get(sectionTitle);
  if (known !== undefined) return resolve(known);
  const number = /^PR #(\d+) review$/u.exec(sectionTitle)?.[1];
  return number === undefined ? sectionTitle : resolve(msg`PR #${{ number }} review`);
}

/** A review comment chip's stored "app.ts +3 to +5" label with its range in the UI language. */
export function reviewCommentChipLabel(
  label: string,
  rangeLabel: string,
  resolve: MessageResolver,
): string {
  return label.endsWith(` ${rangeLabel}`)
    ? `${label.slice(0, -rangeLabel.length)}${reviewCommentRangeText(rangeLabel, resolve)}`
    : label;
}

interface ReviewCommentBlock {
  readonly start: number;
  readonly end: number;
  readonly comment: ReviewInlineComment;
}

/**
 * The `<review_comment>` blocks of `value`, in order. `masked` is `value` with chip references
 * blanked, since a chip label containing the closing tag would otherwise truncate a block.
 */
function parseReviewCommentBlocks(
  value: string,
  masked: string,
  resolve: MessageResolver,
): ReviewCommentBlock[] {
  const blocks: ReviewCommentBlock[] = [];
  const openings = new RegExp(REVIEW_COMMENT_OPENING_PATTERN);
  const lastClose = masked.lastIndexOf(REVIEW_COMMENT_CLOSE);
  for (let opening = openings.exec(masked); opening; opening = openings.exec(masked)) {
    const bodyStart = openings.lastIndex;
    // Nothing past the last close can be a block, so unfinished tags are never validated.
    if (bodyStart > lastClose) break;
    const attributes = readReviewCommentAttributes(
      value.slice(opening.index + "<review_comment".length, bodyStart - 1),
    );
    const startIndex = readNonNegativeInteger(attributes.startIndex);
    const endIndex = readNonNegativeInteger(attributes.endIndex);
    const filePath = attributes.filePath;
    const sectionId = attributes.sectionId;
    // A tag without a usable target is prose; pairing it with a close would swallow a later block.
    if (
      !filePath ||
      filePath.length > REVIEW_COMMENT_FILE_PATH_MAX_CHARS ||
      !sectionId ||
      startIndex === null ||
      endIndex === null
    ) {
      continue;
    }
    const bodyEnd = masked.indexOf(REVIEW_COMMENT_CLOSE, bodyStart);
    const end = bodyEnd + REVIEW_COMMENT_CLOSE.length;
    const body = extractReviewCommentBody(value.slice(bodyStart, bodyEnd));
    blocks.push({
      start: opening.index,
      end,
      comment: {
        id: `review-comment:${blocks.length}:${sectionId}:${filePath}:${startIndex}:${endIndex}`,
        sectionId,
        sectionTitle:
          attributes.sectionTitle?.trim() ||
          resolve(msg({ context: "review comment section" })`Review`),
        filePath,
        startIndex: Math.min(startIndex, endIndex),
        endIndex: Math.max(startIndex, endIndex),
        rangeLabel: attributes.rangeLabel?.trim()
          ? reviewCommentRangeText(attributes.rangeLabel.trim(), resolve)
          : resolve(msg({ context: "review comment range" })`line`),
        text: body.text,
        diff: body.contents,
        fenceLanguage: body.language,
      },
    });
    openings.lastIndex = end;
  }
  return blocks;
}

<<<<<<< HEAD
const isReviewCommentContextRecord = Schema.is(ReviewCommentContextRecord);
=======
const TRUNCATION_MARKER = "\n...[truncated]";

function clampReviewField(value: string, max: number): string {
  if (value.length <= max) return value;
  let end = Math.max(0, max - TRUNCATION_MARKER.length);
  const last = value.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${value.slice(0, end)}${TRUNCATION_MARKER}`;
}

export function buildReviewCommentContextRecord(
  target: ReviewCommentTarget,
  comment: string,
  contextId: ComposerContextId,
): ReviewCommentContextRecord {
  const rangeLabel = clampReviewField(formatReviewSelectedRangeLabel(target), 200);
  const isFileTarget = target.source === "file";
  const body = isFileTarget
    ? getSelectedReviewCommentLines(target)
        .map((line) => line.content)
        .join("\n")
    : formatReviewSelectedDiff(target);
  const fenceLanguage = (
    isFileTarget ? (target.fenceLanguage ?? inferFileCommentFenceLanguage(target.filePath)) : "diff"
  ).slice(0, 64);
  const basename = target.filePath.split(/[\\/]/).at(-1) ?? target.filePath;
  const startIndex = Math.max(0, Math.min(target.startIndex, target.endIndex));
  const endIndex = Math.max(startIndex, Math.max(target.startIndex, target.endIndex));
  return {
    version: 1,
    contextId,
    kind: "review-comment",
    label: sanitizeComposerContextLabel(`${basename} ${rangeLabel}`, "review-comment"),
    sectionId: target.sectionId.slice(0, 255),
    sectionTitle: clampReviewField(target.sectionTitle, 200),
    filePath: target.filePath.slice(0, 2_048),
    startIndex,
    endIndex,
    rangeLabel,
    text: clampReviewField(comment.trim(), COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS),
    diff: clampReviewField(body, COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS),
    fenceLanguage,
  };
}
>>>>>>> b543c802 (fix(mobile): address review findings for Android file annotations)

export function formatReviewCommentContext(target: ReviewCommentTarget, comment: string): string {
  if (target.source !== "file") {
    return formatSharedReviewCommentContext(target, comment);
  }

  const rangeLabel = formatReviewSelectedRangeLabel(target);
  const body = getSelectedReviewCommentLines(target)
    .map((line) => line.content)
    .join("\n");
  const fenceLanguage = target.fenceLanguage ?? inferFileCommentFenceLanguage(target.filePath);
  const longestBacktickRun = Math.max(
    0,
    ...Array.from(body.matchAll(/`+/g), (match) => match[0].length),
  );
  const fence = "`".repeat(Math.max(3, longestBacktickRun + 1));
  return [
    [
      "<review_comment",
      ` sectionId="${escapeReviewCommentAttribute(target.sectionId)}"`,
      ` sectionTitle="${escapeReviewCommentAttribute(target.sectionTitle)}"`,
      ` filePath="${escapeReviewCommentAttribute(target.filePath)}"`,
      ` startIndex="${target.startIndex}"`,
      ` endIndex="${target.endIndex}"`,
      ` rangeLabel="${escapeReviewCommentAttribute(rangeLabel)}"`,
      ">",
    ].join(""),
    comment.trim(),
    `${fence}${fenceLanguage}`,
    body,
    fence,
    "</review_comment>",
  ].join("\n");
}

/** Builds a bounded context record directly, so markup in the note cannot end a block or fence. */
export function reviewCommentComposerDraft(target: ReviewCommentTarget, comment: string) {
  const baseRecord = buildReviewCommentContextRecord(
    target.source === "file" && !target.sectionId.startsWith("file:")
      ? { ...target, sectionId: `file:${target.filePath}` }
      : target,
    comment,
  );
  const record =
    target.source === "file" && target.fenceLanguage !== undefined
      ? { ...baseRecord, sectionId: target.sectionId, fenceLanguage: target.fenceLanguage }
      : target.source === "file"
        ? { ...baseRecord, sectionId: target.sectionId }
        : baseRecord;
  return isReviewCommentContextRecord(record)
    ? { text: formatComposerContextReference(record), records: [record] }
    : upgradeLegacyContextMessage(formatReviewCommentContext(target, comment));
}
export function parseReviewInlineComments(
  value: string,
  context?: OrchestrationMessageContext,
  resolve: MessageResolver = m,
): ReadonlyArray<ReviewInlineComment> {
  const comments: ReviewInlineComment[] = [];
  // Mask chip delimiters: labels containing </review_comment> would otherwise truncate the block.
  const masked = replaceComposerContextReferences(value, (reference) =>
    " ".repeat(reference.source.length),
  );
  for (const block of parseReviewCommentBlocks(value, masked, resolve)) {
    comments.push(block.comment);
  }
  const referencedIds = new Set(
    collectComposerContextReferences(value)
      .filter((reference) => reference.kind === "review-comment")
      .map((reference) => reference.contextId),
  );
  for (const record of context?.records ?? []) {
    if (
      record.kind !== "review-comment" ||
      "payload" in record ||
      record.sectionId.startsWith("pull-request:") ||
      !referencedIds.has(record.contextId)
    ) {
      continue;
    }
    comments.push({
      id: record.contextId,
      sectionId: record.sectionId,
      sectionTitle: record.sectionTitle,
      filePath: record.filePath,
      startIndex: record.startIndex,
      endIndex: record.endIndex,
      rangeLabel: reviewCommentRangeText(record.rangeLabel, resolve),
      text: record.text,
      diff: record.diff,
      ...(record.fenceLanguage !== undefined ? { fenceLanguage: record.fenceLanguage } : {}),
    });
  }
  return comments;
}

/**
 * The draft with its queued comments on `sectionId` moved onto the lines they quote in `files`,
 * chips included, or null when none moved.
 */
export function relocateDraftReviewComments(
  text: string,
  context: OrchestrationMessageContext | undefined,
  sectionId: string,
  files: ReadonlyArray<ReviewRenderableFile>,
): { text: string; context: OrchestrationMessageContext } | null {
  if (!context) return null;
  const moved = new Map<string, ReviewCommentContextRecord>();
  const records = context.records.map((record) => {
    if (record.kind !== "review-comment" || "payload" in record || record.sectionId !== sectionId) {
      return record;
    }
    const file = files.find((candidate) => candidate.path === record.filePath);
    const lines = file?.rows.filter((row): row is ReviewRenderableLineRow => row.kind === "line");
    const relocated = lines && relocateReviewComment(record, lines);
    if (!relocated) return record;
    moved.set(record.contextId, relocated);
    return relocated;
  });
  if (moved.size === 0) return null;
  return {
    text: replaceComposerContextReferences(text, (reference) => {
      const record = moved.get(reference.contextId);
      return record ? formatComposerContextReference(record) : reference.source;
    }),
    context: { ...context, records },
  };
}

export function parseReviewCommentMessageSegments(
  value: string,
  resolve: MessageResolver = m,
): ReadonlyArray<ReviewCommentMessageSegment> {
  const segments: ReviewCommentMessageSegment[] = [];
  let cursor = 0;
  const masked = replaceComposerContextReferences(value, (reference) =>
    " ".repeat(reference.source.length),
  );
  for (const block of parseReviewCommentBlocks(value, masked, resolve)) {
    const beforeText = value.slice(cursor, block.start);
    if (beforeText.length > 0) {
      segments.push({
        kind: "text",
        id: `review-comment-text:${cursor}`,
        text: beforeText,
      });
    }
    segments.push({ kind: "review-comment", comment: block.comment });
    cursor = block.end;
  }

  const rest = value.slice(cursor);
  if (rest.length > 0) {
    segments.push({
      kind: "text",
      id: `review-comment-text:${cursor}`,
      text: rest,
    });
  }

  return segments;
}
