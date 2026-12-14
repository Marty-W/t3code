import {
  formatIssueCommentQuote,
  formatIssueThreadQuote,
  normalizeIssueCitedText,
  type IssueCitationDraft,
  type IssueCitationSource,
  type IssueCitationThreadTarget,
} from "@t3tools/client-runtime/issue-citation";
import { msg, useGT } from "gt-react";
import {
  CopyIcon,
  CornerUpLeftIcon,
  MessageSquareIcon,
  QuoteIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { m } from "~/i18n/messages";
import { useOwnerWindow } from "~/lib/ownerWindow";
import {
  isSelectionRectVisible,
  observeSelectionActions,
  resolveSelectionToolbarMaxWidth,
  resolveSelectionToolbarPosition,
} from "~/lib/selectionActions";
import { MARKDOWN_CHROME_SELECTOR, mathWrapperOf } from "~/markdown-clipboard";

import { Button } from "../ui/button";
import { usePortalContainer } from "../ui/portal-container";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";

const CONTROL_SELECTOR = "button, input, textarea, select, [role=button], [contenteditable]";
const EXCLUDED_SELECTOR = `${CONTROL_SELECTOR}, ${MARKDOWN_CHROME_SELECTOR}, [hidden], [aria-hidden=true], script, style, template, noscript, svg`;
const CELL_SELECTOR = "td, th";
const PARAGRAPH_BREAK_SELECTOR = "p, blockquote, pre, h1, h2, h3, h4, h5, h6, ul, ol, table, hr";
const SOURCE_SELECTOR = "[data-issue-citation-source]";
const POPOVER_MAX_WIDTH = 320;
const POPOVER_MAX_HEIGHT = 440;

type SelectionPlacement = Pick<
  Parameters<typeof resolveSelectionToolbarPosition>[0],
  "bounds" | "selection" | "anchorLeft"
>;

interface ActiveIssueSelection {
  readonly resetKey: string;
  readonly mode: "toolbar" | "popover";
  readonly citation: IssueCitationDraft;
  readonly placement: SelectionPlacement;
}

function excludedAncestor(node: Node): Element | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest(EXCLUDED_SELECTOR) ?? null;
}

function isUnselectable(text: Text): boolean {
  const element = mathWrapperOf(text.parentElement) ?? text.parentElement;
  if (element?.closest(EXCLUDED_SELECTOR)) return true;
  const view = element?.ownerDocument?.defaultView;
  return !!element && !!view && view.getComputedStyle(element).userSelect === "none";
}

function selectedTextBoundary(range: Range, node: Node, last: boolean): Text | null {
  if (!range.intersectsNode(node)) return null;
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node as Text;
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : text.length;
    return start < end && !isUnselectable(text) ? text : null;
  }
  for (
    let child = last ? node.lastChild : node.firstChild;
    child !== null;
    child = last ? child.previousSibling : child.nextSibling
  ) {
    const boundary = selectedTextBoundary(range, child, last);
    if (boundary !== null) return boundary;
  }
  return null;
}

function readSelectedIssueText(root: HTMLElement, range: Range): string {
  const parts: string[] = [];
  const chunks: Array<{ node: Text | Element; start: number; end: number }> = [];
  let length = 0;
  let pendingSep: "" | "\t" | "\n" | "\n\n" = "";

  const queueSep = (next: "\t" | "\n" | "\n\n") => {
    if (next === "\n\n") {
      pendingSep = "\n\n";
    } else if (next === "\n" && pendingSep !== "\n\n") {
      pendingSep = "\n";
    } else if (next === "\t" && pendingSep === "") {
      pendingSep = "\t";
    }
  };

  const append = (node: Text | Element, text: string) => {
    if (pendingSep && length > 0) {
      parts.push(pendingSep);
      length += pendingSep.length;
    }
    pendingSep = "";
    chunks.push({ node, start: length, end: length + text.length });
    parts.push(text);
    length += text.length;
  };

  const visit = (node: Node, insidePre: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text;
      if (text.length === 0) return;
      if (!insidePre && /^[\r\n\t ]*[\r\n][\r\n\t ]*$/.test(text.data)) {
        return;
      }
      append(text, text.data);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element.matches(EXCLUDED_SELECTOR)) return;
    const tag = element.tagName;
    if (tag === "BR") {
      queueSep("\n");
      return;
    }
    const isCell = element.matches(CELL_SELECTOR);
    const isParagraphBreak = element.matches(PARAGRAPH_BREAK_SELECTOR);
    const isRowOrItem = tag === "TR" || tag === "LI" || tag === "DT" || tag === "DD";
    if (isParagraphBreak) queueSep("\n\n");
    else if (isRowOrItem) queueSep("\n");

    const nextPre = insidePre || tag === "PRE";
    if (element.matches("[data-markdown-math]")) {
      append(element, element.getAttribute("data-markdown-copy")?.trim() ?? "");
    } else {
      for (const child of element.childNodes) visit(child, nextPre);
    }

    if (isCell) queueSep("\t");
    else if (isParagraphBreak) queueSep("\n\n");
    else if (isRowOrItem) queueSep("\n");
  };

  visit(root, false);
  const fullText = parts.join("");
  let rawStart: number | null = null;
  let rawEnd = 0;
  for (const chunk of chunks) {
    if (!range.intersectsNode(chunk.node)) continue;
    const start = range.startContainer === chunk.node ? range.startOffset : 0;
    const end = range.endContainer === chunk.node ? range.endOffset : chunk.end - chunk.start;
    if (start === end) continue;
    rawStart ??= chunk.start + start;
    rawEnd = chunk.start + end;
  }
  return rawStart === null ? "" : fullText.slice(rawStart, rawEnd);
}

function hasVisibleSelectionText(
  view: Window,
  viewport: HTMLElement,
  viewportRect: DOMRect,
  range: Range,
): boolean {
  const common = range.commonAncestorContainer;
  const walker = view.document.createTreeWalker(common, NodeFilter.SHOW_TEXT);
  let node: Node | null = common.nodeType === Node.TEXT_NODE ? common : walker.nextNode();
  for (; node !== null; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    if (node.parentElement && view.getComputedStyle(node.parentElement).userSelect === "none") {
      continue;
    }
    const fragment = view.document.createRange();
    fragment.selectNodeContents(node);
    if (node === range.startContainer) fragment.setStart(node, range.startOffset);
    if (node === range.endContainer) fragment.setEnd(node, range.endOffset);
    if (!fragment.toString().trim()) continue;
    const lines = Array.from(fragment.getClientRects());
    if (!lines.some((line) => isSelectionRectVisible(line, [viewportRect]))) continue;
    const clips: Array<Pick<DOMRect, "left" | "right" | "top" | "bottom">> = [viewportRect];
    for (
      let element = node.parentElement;
      element && element !== viewport;
      element = element.parentElement
    ) {
      const style = view.getComputedStyle(element);
      const clipX = style.overflowX !== "visible";
      const clipY = style.overflowY !== "visible";
      if (!clipX && !clipY) continue;
      const bounds = element.getBoundingClientRect();
      const left = bounds.left + element.clientLeft;
      const top = bounds.top + element.clientTop;
      clips.push({
        left: clipX ? left : -Infinity,
        right: clipX ? left + element.clientWidth : Infinity,
        top: clipY ? top : -Infinity,
        bottom: clipY ? top + element.clientHeight : Infinity,
      });
    }
    if (lines.some((line) => isSelectionRectVisible(line, clips))) return true;
  }
  return false;
}

function captureIssueTextSelection(
  view: Window,
  viewport: HTMLElement,
  selection: Selection | null,
): { readonly citation: IssueCitationDraft; readonly placement: SelectionPlacement } | null {
  if (selection === null || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const first = selectedTextBoundary(range, range.commonAncestorContainer, false);
  const last = selectedTextBoundary(range, range.commonAncestorContainer, true);
  if (first === null || last === null) return null;

  const sourceEl = first.parentElement?.closest<HTMLElement>(SOURCE_SELECTOR);
  const lastSourceEl = last.parentElement?.closest<HTMLElement>(SOURCE_SELECTOR);
  if (!sourceEl || sourceEl !== lastSourceEl || !viewport.contains(sourceEl)) return null;

  const startFormula = mathWrapperOf(first.parentElement);
  const endFormula = mathWrapperOf(last.parentElement);
  if (startFormula) range.setStartBefore(startFormula);
  else range.setStart(first, first === range.startContainer ? range.startOffset : 0);
  if (endFormula) range.setEndAfter(endFormula);
  else range.setEnd(last, last === range.endContainer ? range.endOffset : last.length);
  if (
    range.collapsed ||
    !sourceEl.contains(range.startContainer) ||
    !sourceEl.contains(range.endContainer) ||
    excludedAncestor(range.startContainer) !== null ||
    excludedAncestor(range.endContainer) !== null
  ) {
    return null;
  }

  const normalized = normalizeIssueCitedText(readSelectedIssueText(sourceEl, range));
  if (normalized === null) return null;

  const rect = range.getBoundingClientRect();
  const viewportRect = viewport.getBoundingClientRect();
  if (
    !isSelectionRectVisible(rect, [viewportRect]) ||
    !hasVisibleSelectionText(view, viewport, viewportRect, range)
  ) {
    return null;
  }

  const source: IssueCitationSource =
    sourceEl.dataset.issueCitationSource === "comment"
      ? { kind: "comment", author: sourceEl.dataset.issueCitationAuthor || null }
      : { kind: "description" };

  return {
    citation: { text: normalized, source },
    placement: {
      bounds: viewportRect,
      selection: { top: rect.top, bottom: rect.bottom },
      anchorLeft: Math.max(viewportRect.left, rect.left),
    },
  };
}

export function IssueSelectionToolbar({
  viewport,
  displayKey,
  resetKey,
  disabled = false,
  canComment,
  commentDisabled = false,
  threads,
  onQuoteInComment,
  onQuoteInThread,
  onQuoteInNewThread,
}: {
  readonly viewport: HTMLElement | null;
  readonly displayKey: string;
  readonly resetKey: string;
  readonly disabled?: boolean;
  readonly canComment: boolean;
  readonly commentDisabled?: boolean;
  readonly threads: ReadonlyArray<IssueCitationThreadTarget>;
  readonly onQuoteInComment: (markdown: string) => boolean;
  readonly onQuoteInThread: (thread: IssueCitationThreadTarget, markdown: string) => void;
  readonly onQuoteInNewThread: (markdown: string) => void;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const portalContainer = usePortalContainer();
  const [selectionState, setSelectionState] = useState<ActiveIssueSelection | null>(null);
  const [note, setNote] = useState("");
  const actionRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<ReturnType<typeof observeSelectionActions> | null>(null);

  const isStale =
    selectionState !== null &&
    (disabled || viewport === null || selectionState.resetKey !== resetKey);
  if (isStale) {
    setSelectionState(null);
    if (note.length > 0) setNote("");
  }
  const active = isStale ? null : selectionState;
  const isPopover = active?.mode === "popover";
  const readIsPopover = useEffectEvent(() => isPopover);

  const updateSelection = useEffectEvent(() => {
    if (!viewport || readIsPopover()) return;
    const captured = captureIssueTextSelection(view, viewport, view.getSelection());
    setSelectionState(
      captured
        ? {
            resetKey,
            mode: "toolbar",
            citation: captured.citation,
            placement: captured.placement,
          }
        : null,
    );
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the floating toolbar or popover DOM node and places it beside the selection before paint
  useLayoutEffect(() => {
    const node = actionRef.current;
    if (!node || !active) return;
    const viewportSize = { width: view.innerWidth, height: view.innerHeight };
    const availableWidth = resolveSelectionToolbarMaxWidth({
      bounds: active.placement.bounds,
      viewport: viewportSize,
    });
    node.style.left = "0px";
    node.style.maxWidth = `${
      active.mode === "popover" ? Math.min(POPOVER_MAX_WIDTH, availableWidth) : availableWidth
    }px`;
    const initialMaxHeight =
      active.mode === "popover"
        ? Math.max(120, Math.min(POPOVER_MAX_HEIGHT, viewportSize.height - 16))
        : null;
    node.style.maxHeight = initialMaxHeight === null ? "" : `${initialMaxHeight}px`;
    const position = resolveSelectionToolbarPosition({
      ...active.placement,
      size: { width: node.offsetWidth, height: node.offsetHeight },
      viewport: viewportSize,
    });
    const clampedTop =
      active.mode === "popover"
        ? Math.max(8, Math.min(position.y, viewportSize.height - node.offsetHeight - 8))
        : position.y;
    if (active.mode === "popover") {
      node.style.maxHeight = `${Math.max(120, Math.min(POPOVER_MAX_HEIGHT, viewportSize.height - clampedTop - 8))}px`;
    }
    node.style.left = `${position.x}px`;
    node.style.top = `${clampedTop}px`;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the cite popover on outside pointer down without losing typed notes on scroll or window blur
  useEffect(() => {
    if (!isPopover) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && actionRef.current?.contains(target)) return;
      actionsRef.current?.cancel();
      setSelectionState(null);
      setNote("");
    };
    view.document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      view.document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [isPopover, view]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes pointer, scroll, keyboard, and selection events on the issue scroll container
  useEffect(() => {
    if (!viewport || disabled) return;
    const clear = () => {
      if (readIsPopover()) return;
      setSelectionState(null);
      setNote("");
    };
    const actions = observeSelectionActions({
      element: viewport,
      getActionElement: () => actionRef.current,
      restoreAfterScroll: true,
      immediateMultiClick: true,
      onSelection: updateSelection,
      onDismiss: clear,
    });
    actionsRef.current = actions;
    view.document.addEventListener("selectionchange", actions.selectionChanged);
    return () => {
      view.document.removeEventListener("selectionchange", actions.selectionChanged);
      actions.dispose();
      actionsRef.current = null;
    };
  }, [disabled, view, viewport]);

  if (!active || disabled) return null;

  const dismiss = () => {
    actionsRef.current?.cancel();
    setSelectionState(null);
    setNote("");
  };

  if (active.mode === "toolbar") {
    return createPortal(
      <div
        ref={actionRef}
        role="toolbar"
        aria-label={gt`Selection actions`}
        className="fixed z-50 flex flex-wrap gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        onPointerDown={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            dismiss();
          }
        }}
      >
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={gt`Cite selected passage`}
          onClick={() => {
            actionsRef.current?.cancel();
            setNote("");
            setSelectionState({ ...active, mode: "popover" });
          }}
        >
          <QuoteIcon aria-hidden="true" />
          {gt({ context: "verb, button that quotes the selected text" })`Cite`}
        </Button>
      </div>,
      portalContainer ?? view.document.body,
    );
  }

  const { citation } = active;
  const sourceLabel =
    citation.source.kind === "comment"
      ? citation.source.author
        ? gt`${{ key: displayKey }} · ${{ author: citation.source.author }}`
        : gt`${{ key: displayKey }} · Comment`
      : gt`${{ key: displayKey }} · Description`;

  const commentQuote = () => formatIssueCommentQuote({ text: citation.text, note });
  const threadQuote = () =>
    formatIssueThreadQuote({
      displayKey,
      text: citation.text,
      source: citation.source,
      note,
    });

  const finishAndClearSelection = () => {
    view.getSelection()?.removeAllRanges();
    dismiss();
  };

  const copyQuote = () => {
    const markdown = commentQuote();
    finishAndClearSelection();
    const clipboard = view.navigator.clipboard ?? navigator.clipboard;
    if (!clipboard?.writeText) {
      toastManager.add({ type: "error", title: m(msg("Could not copy quote")) });
      return;
    }
    void clipboard.writeText(markdown).then(
      () => {
        toastManager.add({ type: "success", title: m(msg("Quote copied")) });
      },
      () => {
        toastManager.add({ type: "error", title: m(msg("Could not copy quote")) });
      },
    );
  };

  const rowClassName =
    "flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";

  return createPortal(
    <div
      ref={actionRef}
      role="dialog"
      aria-label={gt`Cite passage`}
      className="fixed z-50 flex w-80 flex-col gap-2.5 overflow-y-auto rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          dismiss();
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">
          {sourceLabel}
        </span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Close`}
          onClick={dismiss}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>

      <div className="flex gap-2 rounded-md bg-muted/50 px-2.5 py-2">
        <span aria-hidden className="w-0.5 shrink-0 rounded-full bg-primary" />
        <p className="line-clamp-3 min-w-0 flex-1 whitespace-pre-wrap text-xs text-foreground">
          {citation.text}
        </p>
      </div>

      <Textarea
        autoFocus
        size="sm"
        rows={2}
        aria-label={gt`Add an optional note`}
        placeholder={gt`Add an optional note…`}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />

      <div className="flex flex-col gap-0.5">
        <span className="px-2 pb-0.5 text-2xs font-medium text-muted-foreground">
          {gt`Quote in`}
        </span>
        {canComment ? (
          <button
            type="button"
            disabled={commentDisabled}
            className={`${rowClassName} disabled:cursor-not-allowed disabled:opacity-50`}
            onClick={() => {
              const markdown = commentQuote();
              if (onQuoteInComment(markdown)) {
                finishAndClearSelection();
              }
            }}
          >
            <MessageSquareIcon
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium text-foreground">
                {gt`Issue comment`}
              </span>
              <span className="block truncate text-2xs text-muted-foreground">
                {gt`Insert blockquote into this issue's comment box`}
              </span>
            </span>
          </button>
        ) : null}
        {threads.map((thread) => (
          <button
            key={thread.id}
            type="button"
            className={rowClassName}
            onClick={() => {
              const markdown = threadQuote();
              finishAndClearSelection();
              onQuoteInThread(thread, markdown);
            }}
          >
            {thread.isSource ? (
              <CornerUpLeftIcon
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
              />
            ) : (
              <MessageSquareIcon
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
              />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium text-foreground">
                {thread.title || gt`Untitled thread`}
              </span>
              <span className="block truncate text-2xs text-muted-foreground">
                {thread.isSource ? gt`Current thread` : gt`Linked thread`}
              </span>
            </span>
          </button>
        ))}
        <button
          type="button"
          className={rowClassName}
          onClick={() => {
            const markdown = threadQuote();
            finishAndClearSelection();
            onQuoteInNewThread(markdown);
          }}
        >
          <SquarePenIcon
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-foreground">
              {gt`New thread`}
            </span>
            <span className="block truncate text-2xs text-muted-foreground">
              {gt`Start a new thread with this quote`}
            </span>
          </span>
        </button>
        <button type="button" className={rowClassName} onClick={copyQuote}>
          <CopyIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-foreground">
              {gt`Copy quote`}
            </span>
          </span>
        </button>
      </div>
    </div>,
    portalContainer ?? view.document.body,
  );
}
