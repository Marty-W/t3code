import { RegistryContext } from "@effect/atom-react";
import type { FileContents } from "@pierre/diffs";
import { Editor, type EditorFactory } from "@pierre/diffs/edit";
import { EditProvider, File, Virtualizer } from "@pierre/diffs/react";
import {
  splitSkillFrontmatterRaw,
  utf8ByteLength,
} from "@t3tools/client-runtime/skills/frontmatter";
import { formatSkillBytes } from "@t3tools/client-runtime/skills/list-state";
import {
  buildSkillTextDiff,
  composeSkillFileDraft,
  computeSkillTriggerDelta,
  normalizeSkillLineEndings,
  skillFulltextNoteId,
  type SkillReviewQueueState,
  type SkillTriggerDraft,
} from "@t3tools/client-runtime/skills/tweak";
import {
  setSkillFulltextDraft,
  setSkillTriggerDraft,
} from "@t3tools/client-runtime/skills/tweak-store";
import type { SkillCatalogItem, SkillDocumentState } from "@t3tools/client-runtime/skills/types";
import { fileBasename } from "@t3tools/shared/path";
import { T, useGT } from "gt-react";
import { RotateCcwIcon, SquareArrowOutUpRightIcon } from "lucide-react";
import { useContext, useState } from "react";

import { DiffWorkerPoolProvider } from "~/components/DiffWorkerPoolProvider";
import { useEditableAfterHighlight } from "~/components/files/useEditableAfterHighlight";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useTheme } from "~/hooks/useTheme";
import { useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";

const createEditor: EditorFactory<undefined, undefined> = (editorType, options, editStateKey) =>
  new Editor(editorType, options, editStateKey);

function fileOf(path: string, contents: string, revision: number): FileContents {
  return {
    name: path,
    contents,
    cacheKey: `skill-edit:${path}:${revision}:${contents.length}`,
  };
}

function formatSignedBytes(delta: number): string {
  if (delta > 0) return `+${formatSkillBytes(delta)}`;
  if (delta < 0) return `−${formatSkillBytes(Math.abs(delta))}`;
  return "0 B";
}

function SkillCodeEditorSurface({
  filePath,
  composedDraft,
  truncated,
  onEditContents,
}: {
  readonly filePath: string;
  readonly composedDraft: string;
  readonly truncated: boolean;
  readonly onEditContents: (nextContents: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const diffThemeName = useDiffThemeName(resolvedTheme);
  const normalizedComposed = normalizeSkillLineEndings(composedDraft);

  const [revision, setRevision] = useState(0);
  const [shown, setShown] = useState(() => fileOf(filePath, normalizedComposed, 0));
  const [lastSyncedDraft, setLastSyncedDraft] = useState(normalizedComposed);

  if (normalizedComposed !== lastSyncedDraft) {
    const nextRevision = revision + 1;
    setRevision(nextRevision);
    setLastSyncedDraft(normalizedComposed);
    setShown(fileOf(filePath, normalizedComposed, nextRevision));
  }

  const { ready: editable, onPostRender } = useEditableAfterHighlight(shown);

  return (
    <EditProvider createEditor={createEditor}>
      <Virtualizer
        className="min-h-0 flex-1 overflow-auto"
        config={{ overscrollSize: 600, intersectionObserverMargin: 1200 }}
      >
        <File
          file={shown}
          edit={editable && !truncated}
          onEditChange={({ file }) => {
            const nextNormalized = normalizeSkillLineEndings(file.contents);
            setLastSyncedDraft(nextNormalized);
            onEditContents(file.contents);
          }}
          options={{
            disableFileHeader: true,
            overflow: "scroll",
            theme: diffThemeName,
            preferredHighlighter: PREFERRED_HIGHLIGHTER,
            themeType: resolvedTheme,
            onPostRender: (_container, instance, phase) => onPostRender(instance.file, phase),
          }}
          className="min-h-full"
        />
      </Virtualizer>
    </EditProvider>
  );
}

export function SkillEditPane({
  skill,
  state,
  queueKey,
  queue,
  originalDescription,
  originalInvoke,
  currentTotalAutoBytes,
  onOpenInNvim,
  canOpenInNvim = false,
}: {
  readonly skill: SkillCatalogItem;
  readonly state: Extract<SkillDocumentState, { readonly status: "ready" }>;
  readonly queueKey: string;
  readonly queue: SkillReviewQueueState;
  readonly originalDescription: string;
  readonly originalInvoke: SkillCatalogItem["invoke"];
  readonly currentTotalAutoBytes: number;
  readonly onOpenInNvim?: (() => void) | undefined;
  readonly canOpenInNvim?: boolean;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);

  const skillMdPath = skill.workspace?.skillMdPath ?? null;
  const isSkillMd = skillMdPath !== null && state.activeFilePath === skillMdPath;
  const normalizedOriginal = normalizeSkillLineEndings(state.contents);
  const composedDraft = composeSkillFileDraft({
    contents: state.contents,
    filePath: state.activeFilePath,
    notes: queue.notes,
  });
  const normalizedDraft = normalizeSkillLineEndings(composedDraft);
  const fulltextChanged = normalizedDraft !== normalizedOriginal;

  const frontmatterEditedInText =
    isSkillMd &&
    fulltextChanged &&
    splitSkillFrontmatterRaw(normalizedDraft).rawFrontmatter !==
      splitSkillFrontmatterRaw(normalizedOriginal).rawFrontmatter;

  const triggerDraft: SkillTriggerDraft = queue.triggerDraft ?? {
    description: originalDescription,
    invoke: originalInvoke,
  };
  const triggerDelta = computeSkillTriggerDelta({
    originalDescription,
    originalInvoke,
    draft: triggerDraft,
    currentTotalAutoBytes,
    enabled: skill.enabled,
  });

  const fileOriginalBytes = utf8ByteLength(normalizedOriginal);
  const fileDraftBytes = utf8ByteLength(normalizedDraft);
  const fileByteDelta = fileDraftBytes - fileOriginalBytes;

  const updateTrigger = (next: SkillTriggerDraft) => {
    const unchanged = next.description === originalDescription && next.invoke === originalInvoke;
    setSkillTriggerDraft(registry, queueKey, unchanged ? null : next);
  };

  const handleEditContents = (nextText: string) => {
    const diff = buildSkillTextDiff(state.activeFilePath, state.contents, nextText);
    const frontmatterChanged =
      isSkillMd &&
      splitSkillFrontmatterRaw(normalizeSkillLineEndings(nextText)).rawFrontmatter !==
        splitSkillFrontmatterRaw(normalizedOriginal).rawFrontmatter;
    setSkillFulltextDraft(
      registry,
      queueKey,
      state.activeFilePath,
      diff
        ? {
            id: skillFulltextNoteId(state.activeFilePath),
            source: "fulltext-edit",
            file: state.activeFilePath,
            editedText: nextText,
            note: diff,
          }
        : null,
      frontmatterChanged,
    );
  };

  const handleReset = () => {
    setSkillFulltextDraft(registry, queueKey, state.activeFilePath, null, isSkillMd);
  };

  const signedTriggerDelta = formatSignedBytes(triggerDelta.byteDelta);
  const triggerDeltaLabel =
    triggerDraft.invoke === "typed"
      ? triggerDelta.byteDelta < 0
        ? gt`Auto: ${{ before: formatSkillBytes(triggerDelta.originalAutoBytes) }} → 0 B (${{ delta: signedTriggerDelta }}, Typed) · Total: ${{ total: formatSkillBytes(triggerDelta.projectedTotalAutoBytes) }}`
        : gt`Typed (0 B Auto) · Total: ${{ total: formatSkillBytes(triggerDelta.projectedTotalAutoBytes) }}`
      : triggerDelta.changed
        ? gt`Auto: ${{ before: formatSkillBytes(triggerDelta.originalAutoBytes) }} → ${{ after: formatSkillBytes(triggerDelta.draftAutoBytes) }} (${{ delta: signedTriggerDelta }}) · Total: ${{ total: formatSkillBytes(triggerDelta.projectedTotalAutoBytes) }}`
        : gt`Auto: ${{ bytes: formatSkillBytes(triggerDelta.draftAutoBytes) }} · Total: ${{ total: formatSkillBytes(triggerDelta.projectedTotalAutoBytes) }}`;

  const canReset = fulltextChanged || (isSkillMd && triggerDelta.changed);

  return (
    <div data-skill-edit-pane="" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {isSkillMd ? (
        <div
          data-skill-frontmatter-bar=""
          className="flex shrink-0 flex-col gap-1.5 border-b border-border bg-muted/20 px-5 py-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-48 flex-1">
              <Input
                size="compact"
                aria-label={gt`Trigger description`}
                placeholder={gt`Trigger description`}
                value={triggerDraft.description}
                onChange={(event) =>
                  updateTrigger({ ...triggerDraft, description: event.target.value })
                }
              />
            </div>

            <ToggleGroup
              variant="segmented"
              aria-label={gt`Skill invocation`}
              value={[triggerDraft.invoke]}
              onValueChange={(values) => {
                const next = values[0];
                if (next === "auto" || next === "typed") {
                  updateTrigger({ ...triggerDraft, invoke: next });
                }
              }}
            >
              <Toggle value="auto" data-skill-trigger-invoke="auto">
                {gt({ context: "skill invocation" })`Auto`}
              </Toggle>
              <Toggle value="typed" data-skill-trigger-invoke="typed">
                {gt({ context: "skill invocation" })`Typed`}
              </Toggle>
            </ToggleGroup>

            {canReset ? (
              <Button
                type="button"
                size="xs"
                variant="ghost-muted"
                data-skill-edit-reset=""
                onClick={handleReset}
              >
                <RotateCcwIcon />
                {gt`Reset`}
              </Button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="truncate tabular-nums" data-skill-trigger-delta="">
              {triggerDeltaLabel}
            </span>
            {frontmatterEditedInText ? (
              <Badge variant="outline" size="sm">
                {gt`Frontmatter edited in text`}
              </Badge>
            ) : null}
          </div>
        </div>
      ) : (
        <div
          data-skill-file-header=""
          className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/20 px-5 py-2"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-mono text-xs font-medium text-foreground">
              {fileBasename(state.activeFilePath)}
            </span>
            <span
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
              data-skill-file-bytes=""
            >
              {fulltextChanged
                ? `${formatSkillBytes(fileDraftBytes)} (${formatSignedBytes(fileByteDelta)})`
                : formatSkillBytes(fileOriginalBytes)}
            </span>
          </div>
          {fulltextChanged ? (
            <Button
              type="button"
              size="xs"
              variant="ghost-muted"
              data-skill-edit-reset=""
              onClick={handleReset}
            >
              <RotateCcwIcon />
              {gt`Reset`}
            </Button>
          ) : null}
        </div>
      )}

      {state.truncated ? (
        <div
          role="status"
          data-skill-edit-truncated=""
          className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-muted/40 px-5 py-2 text-xs text-muted-foreground"
        >
          <span>
            <T>This file is truncated and read-only here. Open in nvim to edit the full file.</T>
          </span>
          {onOpenInNvim && canOpenInNvim ? (
            <Button type="button" size="xs" variant="outline" onClick={onOpenInNvim}>
              <SquareArrowOutUpRightIcon />
              {gt`Open in nvim`}
            </Button>
          ) : null}
        </div>
      ) : null}

      <div data-skill-code-editor="" className="flex min-h-0 flex-1 flex-col">
        <DiffWorkerPoolProvider>
          <SkillCodeEditorSurface
            key={`${skill.id}:${state.activeFilePath}`}
            filePath={state.activeFilePath}
            composedDraft={composedDraft}
            truncated={state.truncated}
            onEditContents={handleEditContents}
          />
        </DiffWorkerPoolProvider>
      </div>
    </div>
  );
}
