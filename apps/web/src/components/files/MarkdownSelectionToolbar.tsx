import {
  computeMarkdownChunkStartLines,
  findMarkdownFileAnnotationMatches,
  type MarkdownFileAnnotationMatch,
} from "@t3tools/client-runtime/markdown-file-annotation";
import { joinMarkdownChunks, type MarkdownChunk } from "@t3tools/shared/markdownChunks";
import { T, useGT, useMessages } from "gt-react";
import { ArrowLeftIcon, MessageCircleIcon, QuoteIcon, XIcon } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { isCommentSubmitShortcut } from "~/components/diffs/commentSubmitShortcut";
import { Button } from "~/components/ui/button";
import { usePortalContainer } from "~/components/ui/portal-container";
import { Textarea } from "~/components/ui/textarea";
import { toastManager } from "~/components/ui/toast";
import { useOwnerWindow } from "~/lib/ownerWindow";
import {
  observeSelectionActions,
  resolveSelectionToolbarMaxWidth,
  resolveSelectionToolbarPosition,
} from "~/lib/selectionActions";
import { isMacPlatform } from "~/lib/utils";
import { markdownProseDirection } from "~/textDirection";

import { formatFileCommentRange } from "./fileCommentAnnotations";
import {
  type FileSelectionPlacement,
  resolveVisibleSelectionPlacement,
} from "./FileSelectionToolbar";

export interface MarkdownAnnotationSubmission {
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
}

type MarkdownSelectionRowRange =
  | { readonly startRow: number; readonly endRow: number }
  | "footnotes"
  | "all";

type MarkdownAnnotationMode =
  | { readonly kind: "actions" }
  | {
      readonly kind: "pick-match";
      readonly intent: "quote" | "comment";
      readonly matches: ReadonlyArray<MarkdownFileAnnotationMatch>;
      readonly note: string;
    }
  | {
      readonly kind: "compose";
      readonly match: MarkdownFileAnnotationMatch;
      readonly matches: ReadonlyArray<MarkdownFileAnnotationMatch>;
      readonly note: string;
    };

interface CapturedMarkdownSelection {
  readonly placement: FileSelectionPlacement;
  readonly selectedText: string;
  readonly fallbackText: string | null;
  readonly rowRange: MarkdownSelectionRowRange;
}

interface ActiveMarkdownSelection {
  readonly container: HTMLElement;
  readonly resetKey: string;
  readonly captured: CapturedMarkdownSelection;
  readonly mode: MarkdownAnnotationMode;
}

function isEditableSelectionEndpoint(node: Node): boolean {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest('input, textarea, [contenteditable="true"]') !== null;
}

function findMarkdownRowIndex(node: Node, container: HTMLElement): number | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  const row = element?.closest<HTMLElement>("[data-markdown-find-row]");
  if (!row || !container.contains(row)) return null;
  const value = Number(row.dataset.markdownFindRow);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function resolveSelectionRowRange(
  range: Range,
  container: HTMLElement,
  footnotesItemIndex: number | null,
): MarkdownSelectionRowRange | null {
  let startRow = findMarkdownRowIndex(range.startContainer, container);
  let endRow = findMarkdownRowIndex(range.endContainer, container);

  if (startRow === null || endRow === null) {
    let minRow = Number.POSITIVE_INFINITY;
    let maxRow = -1;
    for (const row of container.querySelectorAll<HTMLElement>("[data-markdown-find-row]")) {
      if (!range.intersectsNode(row)) continue;
      const value = Number(row.dataset.markdownFindRow);
      if (!Number.isInteger(value) || value < 0) continue;
      minRow = Math.min(minRow, value);
      maxRow = Math.max(maxRow, value);
    }
    if (maxRow < 0) return null;
    startRow = minRow;
    endRow = maxRow;
  }

  const minRow = Math.min(startRow, endRow);
  const maxRow = Math.max(startRow, endRow);
  if (
    footnotesItemIndex !== null &&
    (minRow === footnotesItemIndex || maxRow === footnotesItemIndex)
  ) {
    return "footnotes";
  }
  return { startRow: minRow, endRow: maxRow };
}

function unwrapMarkdownCopySnippet(raw: string): string {
  const trimmed = raw.trim();
  const codeMatch = /^`+([\s\S]+?)`+$/.exec(trimmed);
  if (codeMatch?.[1]) return codeMatch[1];
  const linkMatch = /^\[([^\]]+)\]\([^)]+\)$/.exec(trimmed);
  if (linkMatch?.[1]) return linkMatch[1];
  return trimmed;
}

function extractMarkdownCopyFallbackText(range: Range): string | null {
  const fragment = range.cloneContents();
  const copyElements = fragment.querySelectorAll<HTMLElement>("[data-markdown-copy]");
  if (copyElements.length === 0) return null;
  for (const element of copyElements) {
    const raw = element.getAttribute("data-markdown-copy");
    if (raw) {
      element.textContent = unwrapMarkdownCopySnippet(raw);
    }
  }
  const text = fragment.textContent ?? "";
  return text.trim().length > 0 ? text : null;
}

function isWholePreviewSelected(range: Range, container: HTMLElement): boolean {
  const list = container.firstElementChild;
  if (!list) return false;
  const listRange = container.ownerDocument.createRange();
  listRange.selectNode(list);
  return (
    range.compareBoundaryPoints(Range.START_TO_START, listRange) <= 0 &&
    range.compareBoundaryPoints(Range.END_TO_END, listRange) >= 0
  );
}

function captureMarkdownSelection(
  container: HTMLElement,
  view: Window,
  footnotesItemIndex: number | null,
): CapturedMarkdownSelection | null {
  const browserSelection = view.getSelection();
  if (!browserSelection || browserSelection.isCollapsed || browserSelection.rangeCount === 0) {
    return null;
  }
  const range = browserSelection.getRangeAt(0);
  if (
    !container.contains(range.startContainer) ||
    !container.contains(range.endContainer) ||
    isEditableSelectionEndpoint(range.startContainer) ||
    isEditableSelectionEndpoint(range.endContainer)
  ) {
    return null;
  }
  const selectedText = browserSelection.toString();
  if (selectedText.trim().length === 0) return null;

  const rowRange = isWholePreviewSelected(range, container)
    ? "all"
    : resolveSelectionRowRange(range, container, footnotesItemIndex);
  if (rowRange === null) return null;

  const bounds = container.getBoundingClientRect();
  const rects = Array.from(range.getClientRects());
  const placement = resolveVisibleSelectionPlacement(
    bounds,
    rects.length > 0 ? rects : [range.getBoundingClientRect()],
  );
  if (!placement) return null;

  return {
    placement,
    selectedText,
    fallbackText: extractMarkdownCopyFallbackText(range),
    rowRange,
  };
}

function resolveSelectionMatches(
  chunks: ReadonlyArray<MarkdownChunk>,
  definitions: string,
  rowRange: MarkdownSelectionRowRange,
  selectedText: string,
  fallbackText: string | null,
): ReadonlyArray<MarkdownFileAnnotationMatch> {
  if (chunks.length === 0) return [];
  if (rowRange === "all") {
    const fullText = joinMarkdownChunks(chunks);
    const lines = fullText.replace(/\r\n?/g, "\n").split("\n");
    const endLine = Math.max(1, lines.length);
    const preview = (lines[0] ?? "").trim().slice(0, 120);
    return [{ startLine: 1, endLine, preview }];
  }
  const runSearch = (query: string) => {
    if (rowRange === "footnotes") {
      return findMarkdownFileAnnotationMatches(joinMarkdownChunks(chunks), 1, query, definitions);
    }
    const chunkStartLines = computeMarkdownChunkStartLines(chunks);
    const startRow = Math.max(0, Math.min(rowRange.startRow, chunks.length - 1));
    const endRow = Math.max(startRow, Math.min(rowRange.endRow, chunks.length - 1));
    const source =
      startRow === endRow
        ? chunks[startRow]!.text
        : joinMarkdownChunks(chunks.slice(startRow, endRow + 1));
    const startLine = chunkStartLines[startRow] ?? 1;
    return findMarkdownFileAnnotationMatches(source, startLine, query, definitions);
  };
  const primary = runSearch(selectedText);
  if (primary.length > 0 || !fallbackText || fallbackText === selectedText) {
    return primary;
  }
  return runSearch(fallbackText);
}

export function MarkdownSelectionToolbar({
  container,
  chunks,
  definitions,
  footnotesItemIndex,
  resetKey,
  onSubmit,
}: {
  readonly container: HTMLElement | null;
  readonly chunks: ReadonlyArray<MarkdownChunk>;
  readonly definitions: string;
  readonly footnotesItemIndex: number | null;
  readonly resetKey: string;
  readonly onSubmit: (submission: MarkdownAnnotationSubmission) => void;
}) {
  const [activeSelection, setActiveSelection] = useState<ActiveMarkdownSelection | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const actionsRef = useRef<ReturnType<typeof observeSelectionActions> | null>(null);
  const gt = useGT();
  const messages = useMessages();
  const view = useOwnerWindow();
  const portalContainer = usePortalContainer();

  const isStale =
    activeSelection !== null &&
    (container === null ||
      activeSelection.container !== container ||
      activeSelection.resetKey !== resetKey);
  if (isStale) {
    setActiveSelection(null);
  }
  const selection = isStale ? null : activeSelection;
  const isComposingNote = selection?.mode.kind === "compose";

  const readSelection = useEffectEvent(() =>
    container ? captureMarkdownSelection(container, view, footnotesItemIndex) : null,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the popover DOM node and places it beside the selection before paint
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar || !selection) return;
    const viewport = { width: view.innerWidth, height: view.innerHeight };
    toolbar.style.left = "0px";
    toolbar.style.maxWidth = `${resolveSelectionToolbarMaxWidth({ bounds: selection.captured.placement.bounds, viewport })}px`;
    const position = resolveSelectionToolbarPosition({
      ...selection.captured.placement,
      size: { width: toolbar.offsetWidth, height: toolbar.offsetHeight },
      viewport,
    });
    toolbar.style.left = `${position.x}px`;
    toolbar.style.top = `${position.y}px`;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the comment textarea when entering compose mode
  useLayoutEffect(() => {
    if (!isComposingNote) return;
    textareaRef.current?.focus({ preventScroll: true });
  }, [isComposingNote]);

  const isInteractiveMode = selection !== null && selection.mode.kind !== "actions";
  const readIsInteractiveMode = useEffectEvent(() => isInteractiveMode);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes interactive pick/compose dialogs on outside pointer down without losing drafts to scroll or blur
  useEffect(() => {
    if (!isInteractiveMode) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && toolbarRef.current?.contains(target)) return;
      actionsRef.current?.cancel();
      setActiveSelection(null);
    };
    view.document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      view.document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [isInteractiveMode, view]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes pointer, scroll, keyboard, and selection events on the rendered Markdown container
  useEffect(() => {
    if (!container) return;
    const clear = () => {
      if (readIsInteractiveMode()) return;
      setActiveSelection(null);
    };
    const update = () => {
      if (readIsInteractiveMode()) return;
      const next = readSelection();
      setActiveSelection(
        next ? { container, resetKey, captured: next, mode: { kind: "actions" } } : null,
      );
    };
    const actions = observeSelectionActions({
      element: container,
      getActionElement: () => toolbarRef.current,
      restoreAfterScroll: true,
      immediateMultiClick: true,
      onSelection: update,
      onDismiss: clear,
    });
    actionsRef.current = actions;
    view.document.addEventListener("selectionchange", actions.selectionChanged);
    return () => {
      view.document.removeEventListener("selectionchange", actions.selectionChanged);
      actions.dispose();
      actionsRef.current = null;
    };
  }, [container, resetKey, view]);

  if (!selection || !container) return null;

  const dismiss = () => {
    actionsRef.current?.cancel();
    setActiveSelection(null);
  };

  const commitMatch = (match: MarkdownFileAnnotationMatch, note: string) => {
    onSubmit({
      startLine: match.startLine,
      endLine: match.endLine,
      text: note.trim(),
    });
    view.getSelection()?.removeAllRanges();
    dismiss();
  };

  const beginAction = (intent: "quote" | "comment") => {
    const captured =
      captureMarkdownSelection(container, view, footnotesItemIndex) ?? selection.captured;
    const matches = resolveSelectionMatches(
      chunks,
      definitions,
      captured.rowRange,
      captured.selectedText,
      captured.fallbackText,
    );
    if (matches.length === 0) {
      dismiss();
      toastManager.add({
        type: "info",
        title: gt`Unable to locate passage`,
        description: gt`Select more surrounding text to annotate this passage accurately.`,
      });
      return;
    }
    if (matches.length === 1) {
      if (intent === "quote") {
        commitMatch(matches[0]!, "");
        return;
      }
      setActiveSelection({
        ...selection,
        captured,
        mode: { kind: "compose", match: matches[0]!, matches, note: "" },
      });
      return;
    }
    setActiveSelection({
      ...selection,
      captured,
      mode: { kind: "pick-match", intent, matches, note: "" },
    });
  };

  const mode = selection.mode;
  const shortcut = `${isMacPlatform(navigator.platform) ? "⌘" : "Ctrl"} + Enter`;

  return createPortal(
    <div
      ref={toolbarRef}
      role={mode.kind === "actions" ? "toolbar" : "dialog"}
      aria-label={
        mode.kind === "actions"
          ? gt`Selection actions`
          : mode.kind === "pick-match"
            ? gt`Choose passage`
            : gt`Comment on selection`
      }
      data-file-selection-toolbar=""
      data-markdown-selection-mode={mode.kind}
      className={
        mode.kind === "actions"
          ? "fixed z-50 flex flex-wrap gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          : "fixed z-50 flex w-80 max-w-full flex-col gap-2 rounded-lg border border-border bg-popover p-2.5 text-popover-foreground shadow-lg"
      }
      onPointerDown={(event) => {
        if (mode.kind === "actions") {
          event.preventDefault();
        }
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          dismiss();
        }
      }}
    >
      {mode.kind === "actions" ? (
        <>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={gt`Quote selection in composer`}
            onClick={() => beginAction("quote")}
          >
            <QuoteIcon aria-hidden="true" />
            {gt({ context: "verb, quotes selected code into the prompt" })`Quote`}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={gt`Comment on selection`}
            onClick={() => beginAction("comment")}
          >
            <MessageCircleIcon aria-hidden="true" />
            {gt({ context: "verb, adds a comment on selected code" })`Comment`}
          </Button>
        </>
      ) : mode.kind === "pick-match" ? (
        <>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-foreground">
                <T>Choose passage</T>
              </div>
              <p className="text-2xs text-muted-foreground">
                <T>This text appears more than once. Choose the passage you selected.</T>
              </p>
            </div>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Close`}
              onClick={dismiss}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </div>
          <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
            {mode.matches.map((match) => {
              const rangeLabel = formatFileCommentRange(match.startLine, match.endLine, messages);
              return (
                <button
                  key={`${match.startLine}:${match.endLine}`}
                  type="button"
                  data-markdown-passage-choice={`${match.startLine}:${match.endLine}`}
                  className="flex w-full cursor-pointer flex-col gap-0.5 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={() => {
                    if (mode.intent === "quote") {
                      commitMatch(match, "");
                      return;
                    }
                    setActiveSelection({
                      ...selection,
                      mode: { kind: "compose", match, matches: mode.matches, note: mode.note },
                    });
                  }}
                >
                  <span className="font-mono text-2xs font-medium text-foreground">
                    {rangeLabel}
                  </span>
                  <span className="truncate font-mono text-xs text-muted-foreground">
                    {match.preview}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            {mode.matches.length > 1 ? (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Choose a different passage`}
                onClick={() =>
                  setActiveSelection({
                    ...selection,
                    mode: {
                      kind: "pick-match",
                      intent: "comment",
                      matches: mode.matches,
                      note: mode.note,
                    },
                  })
                }
              >
                <ArrowLeftIcon aria-hidden="true" />
              </Button>
            ) : null}
            <span className="shrink-0 font-mono text-2xs font-medium text-foreground">
              {formatFileCommentRange(mode.match.startLine, mode.match.endLine, messages)}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">
              {mode.match.preview}
            </span>
          </div>
          <Textarea
            ref={textareaRef}
            size="sm"
            rows={2}
            value={mode.note}
            dir={markdownProseDirection(mode.note)}
            placeholder={gt`Add a comment…`}
            aria-label={gt`Comment on lines ${{
              rangeLabel: formatFileCommentRange(
                mode.match.startLine,
                mode.match.endLine,
                messages,
              ),
            }}`}
            onChange={(event) => {
              const nextNote = event.target.value;
              setActiveSelection((current) =>
                current?.mode.kind === "compose"
                  ? { ...current, mode: { ...current.mode, note: nextNote } }
                  : current,
              );
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) {
                event.stopPropagation();
                return;
              }
              if (isCommentSubmitShortcut(event, mode.note, false)) {
                event.preventDefault();
                commitMatch(mode.match, mode.note);
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-auto text-3xs text-muted-foreground/70">
              {gt`${{ shortcut }} to send`}
            </span>
            <Button type="button" variant="ghost-muted" size="xs" onClick={dismiss}>
              <T>Cancel</T>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => commitMatch(mode.match, mode.note)}
            >
              <QuoteIcon aria-hidden="true" />
              {gt({ context: "verb, quotes selected code into the prompt" })`Quote`}
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={mode.note.trim().length === 0}
              onClick={() => commitMatch(mode.match, mode.note)}
            >
              {gt({ context: "verb, submit button" })`Comment`}
            </Button>
          </div>
        </>
      )}
    </div>,
    portalContainer ?? view.document.body,
  );
}
