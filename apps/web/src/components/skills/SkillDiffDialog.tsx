import { pickSkillDiffSource, resolveSkillDiffFolder } from "@t3tools/client-runtime/skills/diff";
import type { SkillQueuedNote, SkillWorkspaceLocation } from "@t3tools/client-runtime/skills/types";
import type {
  EnvironmentId,
  ReviewDiffFileContentsInput,
  ReviewDiffFileContentsResult,
  ReviewDiffFileStat,
  ReviewDiffPreviewSource,
} from "@t3tools/contracts";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import { structuredPatch } from "diff";
import { T, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";

type GitDiffKind = "working-tree" | "branch-range";
type SkillDiffTab = "draft" | GitDiffKind;

function groupPatchLines(lines: readonly string[]) {
  const groups: Array<{ start: number; prefix: string; lines: string[] }> = [];
  for (const [start, line] of lines.entries()) {
    const prefix =
      line.startsWith("+++") || line.startsWith("---") || line.startsWith("@@")
        ? "@"
        : line.charAt(0);
    const last = groups.at(-1);
    if (last?.prefix === prefix) last.lines.push(line);
    else groups.push({ start, prefix, lines: [line] });
  }
  return groups;
}

function UnifiedDiffBlock({ text }: { readonly text: string }) {
  return (
    <pre className="overflow-x-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-5">
      {groupPatchLines(text.split("\n")).map(({ start, prefix, lines }) => (
        <div
          key={start}
          className={cn(
            "whitespace-pre",
            prefix === "+"
              ? "text-success-foreground"
              : prefix === "-"
                ? "text-destructive-foreground"
                : prefix === "@"
                  ? "text-muted-foreground"
                  : "text-foreground",
          )}
        >
          {lines.join("\n")}
        </div>
      ))}
    </pre>
  );
}

function useSkillDiffSource(environmentId: EnvironmentId, cwd: string, kind: GitDiffKind) {
  const messages = useMessages();
  const preview = useEnvironmentQuery(
    reviewEnvironment.diffPreview({
      environmentId,
      input: { cwd, sourceKind: kind, metadataOnly: true },
    }),
    messages,
  );
  const source = preview.data?.sources.find((entry) => entry.kind === kind);
  return {
    kind,
    preview,
    source,
    files: source?.files ?? [],
  };
}

export type SkillDiffFileContentsLoader = (
  target: {
    readonly environmentId: EnvironmentId;
    readonly input: ReviewDiffFileContentsInput;
  },
  options: { readonly signal: AbortSignal },
) => Promise<AtomCommandResult<ReviewDiffFileContentsResult, unknown>>;

function SkillFilePatch({
  environmentId,
  cwd,
  source,
  file,
  loadDiffFileContents,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly source: ReviewDiffPreviewSource;
  readonly file: ReviewDiffFileStat;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const defaultRead = useAtomCommand(reviewEnvironment.diffFileContents, { reportFailure: false });
  const read = loadDiffFileContents ?? defaultRead;
  const [result, setResult] = useState<AtomCommandResult<
    ReviewDiffFileContentsResult,
    unknown
  > | null>(null);
  const oldPath = file.previousPath ?? file.path;

  const load = useEffectEvent((signal: AbortSignal) =>
    read(
      {
        environmentId,
        input: {
          cwd,
          sourceKind: source.kind,
          baseRef: source.baseRef,
          headRef: source.headRef,
          oldPath,
          newPath: file.path,
          changeType: file.changeType ?? "change",
        },
      },
      { signal },
    ),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetches the selected diff file contents and cancels on file switch or dialog close.
  useEffect(() => {
    if (result !== null) return;
    const request = new AbortController();
    void load(request.signal).then((response) => {
      if (!request.signal.aborted) setResult(response);
    });
    return () => request.abort();
  }, [result]);

  if (result === null) {
    return <p className="text-xs text-muted-foreground">{gt`Loading diff…`}</p>;
  }
  if (result._tag === "Failure") {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-xs text-destructive-foreground">
          {formatEnvironmentQueryError(result.cause, messages)}
        </p>
        <Button type="button" size="xs" variant="outline" onClick={() => setResult(null)}>
          {gt`Retry`}
        </Button>
      </div>
    );
  }

  const patch = structuredPatch(
    oldPath,
    file.path,
    result.value.oldContents,
    result.value.newContents,
    undefined,
    undefined,
    { timeout: 100 },
  );
  if (!patch || patch.hunks.reduce((count, hunk) => count + hunk.lines.length, 0) > 1000) {
    return (
      <p className="text-xs text-muted-foreground">{gt`This file is too large to preview.`}</p>
    );
  }
  if (patch.hunks.length === 0) {
    return <p className="text-xs text-muted-foreground">{gt`No text changes`}</p>;
  }

  const formatted = patch.hunks
    .map(
      (hunk) =>
        `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@\n${hunk.lines.join("\n")}`,
    )
    .join("\n");

  return <UnifiedDiffBlock text={formatted} />;
}

export function SkillDiffDialog({
  open,
  onOpenChange,
  environmentId,
  skillName,
  workspace,
  draftNotes = [],
  loadDiffFileContents,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly environmentId: EnvironmentId;
  readonly skillName: string;
  readonly workspace: SkillWorkspaceLocation;
  readonly draftNotes?: readonly SkillQueuedNote[];
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { cwd, relativeDir } = workspace;
  const draftDiffs = draftNotes.filter(
    (item) =>
      item.source === "fulltext-edit" ||
      item.source === "trigger-edit" ||
      (item.source === "section-tweak" && item.editedText !== undefined),
  );
  const hasDraft = draftDiffs.length > 0;

  const vcsStatus = useEnvironmentQuery(
    open
      ? vcsEnvironment.status({
          environmentId,
          input: { cwd, includeRemote: false, omitWorkingTreeFiles: true },
        })
      : null,
    messages,
  );
  const working = useSkillDiffSource(environmentId, cwd, "working-tree");
  const branch = useSkillDiffSource(environmentId, cwd, "branch-range");
  const [chosenKind, setKind] = useState<SkillDiffTab | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  const showingDraft = hasDraft && (chosenKind === "draft" || chosenKind === null);
  const preferred = chosenKind === "branch-range" ? branch : working;
  const sources =
    chosenKind === null && !working.preview.isPending ? [working, branch] : [preferred];
  const skillDiffDir = resolveSkillDiffFolder({
    cwd,
    relativeDir,
    repoRootPath: vcsStatus.data?.workingTree.rootPath ?? null,
  });
  const match = pickSkillDiffSource(sources, skillDiffDir);
  const { kind, preview, source } =
    match?.source ??
    sources.find((entry) => entry.preview.isPending || entry.preview.error) ??
    preferred;
  const files = match?.files ?? [];
  const selected = files.find((file) => file.path === selectedPath) ?? files[0] ?? null;
  const waitingForRepoRoot = vcsStatus.data === null && vcsStatus.error === null;
  const loading = (preview.isPending || waitingForRepoRoot) && !selected;
  const activeTab: SkillDiffTab = showingDraft ? "draft" : kind;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{gt`Skill diff · ${{ name: skillName }}`}</DialogTitle>
          <DialogDescription>
            <span className="font-mono text-xs">{relativeDir || cwd}</span>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-3">
            <ToggleGroup
              variant="segmented"
              aria-label={gt`Diff source`}
              value={[activeTab]}
              onValueChange={(values) => {
                const next = values[0];
                if (next === "draft" || next === "working-tree" || next === "branch-range") {
                  setKind(next);
                  setSelectedPath(null);
                }
              }}
            >
              {hasDraft ? <Toggle value="draft">{gt`Draft`}</Toggle> : null}
              <Toggle value="working-tree">{gt`Working tree`}</Toggle>
              <Toggle value="branch-range">{gt`Branch changes`}</Toggle>
            </ToggleGroup>

            {showingDraft ? (
              <div className="flex flex-col gap-3">
                {draftDiffs.map((item) => (
                  <div key={item.id} className="flex flex-col gap-1.5">
                    <span className="font-mono text-xs text-muted-foreground">
                      {item.heading ? `${item.file} · ${item.heading}` : item.file}
                    </span>
                    <UnifiedDiffBlock text={item.note} />
                  </div>
                ))}
              </div>
            ) : preview.error ? (
              <div className="flex flex-col items-start gap-2">
                <p className="text-sm text-destructive-foreground">{preview.error}</p>
                <Button type="button" size="xs" variant="outline" onClick={preview.refresh}>
                  {gt`Retry`}
                </Button>
              </div>
            ) : loading ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                <T>Loading changes…</T>
              </p>
            ) : (
              <>
                {source?.truncated ? (
                  <p className="text-xs text-muted-foreground">
                    <T>Preview truncated</T>
                  </p>
                ) : null}
                {selected && source ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
                      {files.map((file) => {
                        const isSelected = file.path === selected.path;
                        return (
                          <button
                            key={file.path}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setKind(kind);
                              setSelectedPath(file.path);
                            }}
                            className={cn(
                              "flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left font-mono text-xs transition-colors",
                              isSelected
                                ? "bg-accent text-accent-foreground"
                                : "hover:bg-accent/50",
                            )}
                          >
                            <span className="min-w-0 flex-1 truncate">{file.path}</span>
                            <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                              {file.additions > 0 ? (
                                <span className="text-success-foreground">{`+${file.additions}`}</span>
                              ) : null}
                              {file.deletions > 0 ? (
                                <span className="text-destructive-foreground">{`-${file.deletions}`}</span>
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <SkillFilePatch
                      key={JSON.stringify([source.diffHash, kind, selected.path])}
                      environmentId={environmentId}
                      cwd={cwd}
                      source={source}
                      file={selected}
                      loadDiffFileContents={loadDiffFileContents}
                    />
                  </div>
                ) : !source?.truncated ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    <T>No changes in this skill folder</T>
                  </p>
                ) : null}
              </>
            )}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
