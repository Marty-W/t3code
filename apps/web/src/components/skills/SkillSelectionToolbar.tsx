import {
  buildSkillCopyQuote,
  buildSkillThreadQuote,
  normalizeSkillCitedText,
} from "@t3tools/client-runtime/skills/citation";
import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import { msg, T, useGT } from "gt-react";
import { CopyIcon, MessageSquarePlusIcon, SquarePenIcon, XIcon } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { isCommentSubmitShortcut } from "~/components/diffs/commentSubmitShortcut";
import { Button } from "~/components/ui/button";
import { usePortalContainer } from "~/components/ui/portal-container";
import { Textarea } from "~/components/ui/textarea";
import { toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";
import { useOwnerWindow } from "~/lib/ownerWindow";
import {
  isSelectionRectVisible,
  observeSelectionActions,
  resolveSelectionToolbarMaxWidth,
  resolveSelectionToolbarPosition,
} from "~/lib/selectionActions";
import { isMacPlatform } from "~/lib/utils";
import { MARKDOWN_CHROME_SELECTOR, mathWrapperOf } from "~/markdown-clipboard";

const CONTROL_SELECTOR = "button, input, textarea, select, [role=button], [contenteditable]";
const EXCLUDED_SELECTOR = `${CONTROL_SELECTOR}, ${MARKDOWN_CHROME_SELECTOR}, [hidden], [aria-hidden=true], script, style, template, noscript, svg`;
const BLOCK_SELECTOR =
  "address, article, aside, blockquote, dd, div, dl, dt, figcaption, figure, footer, h1, h2, h3, h4, h5, h6, header, hr, li, main, nav, ol, p, pre, section, table, td, th, tr, ul";
const SOURCE_SELECTOR = "[data-skill-citation-source]";
const POPOVER_MAX_WIDTH = 340;
const POPOVER_MAX_HEIGHT = 440;

type SelectionPlacement = Pick<
  Parameters<typeof resolveSelectionToolbarPosition>[0],
  "bounds" | "selection" | "anchorLeft"
>;

interface ActiveSkillSelection {
  readonly resetKey: string;
  readonly mode: "toolbar" | "compose";
  readonly text: string;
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

function readSelectedSkillText(root: HTMLElement, range: Range): string {
  const parts: string[] = [];
  const chunks: Array<{ node: Text | Element; start: number; end: number }> = [];
  let length = 0;
  let separator = false;

  const append = (node: Text | Element, text: string) => {
    if (separator && length > 0) {
      parts.push("\n");
      length += 1;
    }
    separator = false;
    chunks.push({ node, start: length, end: length + text.length });
    parts.push(text);
    length += text.length;
  };

  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text;
      if (text.length > 0) append(text, text.data);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element.matches(EXCLUDED_SELECTOR)) return;
    const block = element.matches(BLOCK_SELECTOR);
    if (block || element.tagName === "BR") separator = true;
    if (element.matches("[data-markdown-math]")) {
      append(element, element.getAttribute("data-markdown-copy")?.trim() ?? "");
    } else {
      for (const child of element.childNodes) visit(child);
    }
    if (block) separator = true;
  };

  visit(root);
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

function captureSkillTextSelection(
  view: Window,
  viewport: HTMLElement,
  selection: Selection | null,
): { readonly text: string; readonly placement: SelectionPlacement } | null {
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

  const normalized = normalizeSkillCitedText(readSelectedSkillText(sourceEl, range));
  if (normalized === null) return null;

  const rect = range.getBoundingClientRect();
  const viewportRect = viewport.getBoundingClientRect();
  if (!isSelectionRectVisible(rect, [viewportRect])) return null;

  return {
    text: normalized,
    placement: {
      bounds: viewportRect,
      selection: { top: rect.top, bottom: rect.bottom },
      anchorLeft: Math.max(viewportRect.left, rect.left),
    },
  };
}

export function SkillSelectionToolbar({
  viewport,
  skill,
  filePath,
  fileLabel,
  resetKey,
  disabled = false,
  canQuoteInThread,
  onQueueAnnotation,
  onQuoteInThread,
}: {
  readonly viewport: HTMLElement | null;
  readonly skill: Pick<SkillCatalogItem, "name" | "origin">;
  readonly filePath: string;
  readonly fileLabel: string;
  readonly resetKey: string;
  readonly disabled?: boolean;
  readonly canQuoteInThread: boolean;
  readonly onQueueAnnotation: (quote: string, note: string) => void;
  readonly onQuoteInThread: (markdown: string) => void;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const portalContainer = usePortalContainer();
  const [selectionState, setSelectionState] = useState<ActiveSkillSelection | null>(null);
  const [note, setNote] = useState("");
  const actionRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const actionsRef = useRef<ReturnType<typeof observeSelectionActions> | null>(null);

  const isStale =
    selectionState !== null &&
    (disabled || viewport === null || selectionState.resetKey !== resetKey);
  if (isStale) {
    setSelectionState(null);
    if (note.length > 0) setNote("");
  }
  const active = isStale ? null : selectionState;
  const isComposing = active?.mode === "compose";

  const updateSelection = useEffectEvent(() => {
    if (!viewport) return;
    const captured = captureSkillTextSelection(view, viewport, view.getSelection());
    setSelectionState(
      captured
        ? {
            resetKey,
            mode: "toolbar",
            text: captured.text,
            placement: captured.placement,
          }
        : null,
    );
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measures the floating selection toolbar and positions it beside the highlighted passage before paint.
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
      active.mode === "compose" ? Math.min(POPOVER_MAX_WIDTH, availableWidth) : availableWidth
    }px`;
    node.style.maxHeight =
      active.mode === "compose"
        ? `${Math.max(180, Math.min(POPOVER_MAX_HEIGHT, viewportSize.height - 16))}px`
        : "";
    const position = resolveSelectionToolbarPosition({
      ...active.placement,
      size: { width: node.offsetWidth, height: node.offsetHeight },
      viewport: viewportSize,
    });
    node.style.left = `${position.x}px`;
    node.style.top = `${position.y}px`;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Focuses the note textarea when opening the annotation composer.
  useLayoutEffect(() => {
    if (!isComposing) return;
    textareaRef.current?.focus({ preventScroll: true });
  }, [isComposing]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Observes pointer, scroll, keyboard, and selection events on the skill reader scroll container.
  useEffect(() => {
    if (!viewport || disabled) return;
    const clear = () => {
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

  const finishAndClearSelection = () => {
    view.getSelection()?.removeAllRanges();
    dismiss();
  };

  const copyQuote = (noteText = "") => {
    const markdown = buildSkillCopyQuote({ text: active.text, note: noteText });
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

  const quoteIntoThread = (noteText = "") => {
    const markdown = buildSkillThreadQuote({
      skill,
      filePath,
      text: active.text,
      note: noteText,
      includeForkHint: true,
    });
    finishAndClearSelection();
    onQuoteInThread(markdown);
  };

  const submitQueuedNote = () => {
    const quote = active.text;
    const noteText = note;
    finishAndClearSelection();
    onQueueAnnotation(quote, noteText);
  };

  if (active.mode === "toolbar") {
    return createPortal(
      <div
        ref={actionRef}
        role="toolbar"
        aria-label={gt`Selection actions`}
        data-skill-selection-toolbar=""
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
          onClick={() => {
            actionsRef.current?.cancel();
            setNote("");
            setSelectionState({ ...active, mode: "compose" });
          }}
        >
          <MessageSquarePlusIcon aria-hidden="true" />
          {gt`Queue note`}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => copyQuote()}>
          <CopyIcon aria-hidden="true" />
          {gt`Copy quote`}
        </Button>
        {canQuoteInThread ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => quoteIntoThread()}>
            <SquarePenIcon aria-hidden="true" />
            {gt`Quote into thread`}
          </Button>
        ) : null}
      </div>,
      portalContainer ?? view.document.body,
    );
  }

  const shortcut = `${isMacPlatform(navigator.platform) ? "⌘" : "Ctrl"} + Enter`;

  return createPortal(
    <div
      ref={actionRef}
      role="dialog"
      aria-label={gt`Queue annotation`}
      data-skill-selection-toolbar=""
      className="fixed z-50 flex w-84 flex-col gap-2.5 overflow-y-auto rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          dismiss();
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
          {fileLabel}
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
          {active.text}
        </p>
      </div>

      <Textarea
        ref={textareaRef}
        size="sm"
        rows={2}
        aria-label={gt`Add an optional note`}
        placeholder={gt`Add a note about this passage…`}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) {
            event.stopPropagation();
            return;
          }
          if (isCommentSubmitShortcut(event, note, false, true)) {
            event.preventDefault();
            submitQueuedNote();
          }
        }}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-auto text-3xs text-muted-foreground/80">
          {gt`${{ shortcut }} to queue`}
        </span>
        <Button type="button" size="xs" variant="ghost-muted" onClick={dismiss}>
          <T>Cancel</T>
        </Button>
        <Button type="button" size="xs" variant="outline" onClick={() => copyQuote(note)}>
          <CopyIcon aria-hidden="true" />
          {gt`Copy quote`}
        </Button>
        {canQuoteInThread ? (
          <Button type="button" size="xs" variant="outline" onClick={() => quoteIntoThread(note)}>
            <SquarePenIcon aria-hidden="true" />
            {gt`Quote into thread`}
          </Button>
        ) : null}
        <Button type="button" size="xs" onClick={submitQueuedNote}>
          {gt`Queue note`}
        </Button>
      </div>
    </div>,
    portalContainer ?? view.document.body,
  );
}
