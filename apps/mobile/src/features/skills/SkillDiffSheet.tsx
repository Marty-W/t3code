import { pickSkillDiffSource, resolveSkillDiffFolder } from "@t3tools/client-runtime/skills/diff";
import type { SkillQueuedNote, SkillWorkspaceLocation } from "@t3tools/client-runtime/skills/types";
import type {
  EnvironmentId,
  ReviewDiffFileStat,
  ReviewDiffPreviewSource,
} from "@t3tools/contracts";
import { structuredPatch } from "diff";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { Sheet } from "../../components/ui/Sheet";
import { useSheetContentBottomInset } from "../../components/ui/useBarInset";
import { cn } from "../../lib/cn";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { reviewEnvironment } from "../../state/review";
import { useAtomCommand } from "../../state/use-atom-command";
import { vcsEnvironment } from "../../state/vcs";
import { PullRequestDiffStats } from "../pull-requests/PullRequestPresentation";
import { buildReviewParsedDiff, type ReviewGitSectionKind } from "../review/reviewModel";

type SkillDiffTab = "draft" | ReviewGitSectionKind;

function useDiffSource(environmentId: EnvironmentId, cwd: string, kind: ReviewGitSectionKind) {
  const messages = useMessages();
  const preview = useEnvironmentQuery(
    reviewEnvironment.diffPreview({
      environmentId,
      input: { cwd, sourceKind: kind, metadataOnly: true },
    }),
  );
  const source = preview.data?.sources.find((entry) => entry.kind === kind);
  const fallback =
    source && !source.files && source.diff
      ? buildReviewParsedDiff(source.diff, source.diffHash, messages)
      : null;
  return {
    kind,
    preview,
    source,
    files: source?.files ?? (fallback?.kind === "files" ? fallback.files : []),
  };
}

export function SkillDiffSheet(props: {
  readonly environmentId: EnvironmentId;
  readonly workspace: SkillWorkspaceLocation;
  readonly draftNotes?: readonly SkillQueuedNote[];
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const bottom = useSheetContentBottomInset();
  const {
    environmentId,
    workspace: { cwd, relativeDir },
  } = props;
  const draftDiffs = (props.draftNotes ?? []).filter(
    (item) =>
      item.source === "fulltext-edit" ||
      item.source === "trigger-edit" ||
      (item.source === "section-tweak" && item.editedText !== undefined),
  );
  const hasDraft = draftDiffs.length > 0;
  const vcsStatus = useEnvironmentQuery(
    vcsEnvironment.status({
      environmentId,
      input: { cwd, includeRemote: false, omitWorkingTreeFiles: true },
    }),
  );
  const working = useDiffSource(environmentId, cwd, "working-tree");
  const branch = useDiffSource(environmentId, cwd, "branch-range");
  const [chosenKind, setKind] = useState<SkillDiffTab | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const showingDraft = hasDraft && (chosenKind === "draft" || chosenKind === null);
  const preferred = chosenKind === "branch-range" ? branch : working;
  const sources =
    chosenKind === null && !working.preview.isPending ? [working, branch] : [preferred];
  const skillDiffDir = resolveSkillDiffFolder({
    cwd,
    relativeDir,
    repoRootPath: vcsStatus.data?.workingTree.rootPath,
  });
  const match = pickSkillDiffSource(sources, skillDiffDir);
  const { kind, preview, source } =
    match?.source ??
    sources.find((entry) => entry.preview.isPending || entry.preview.error) ??
    preferred;
  const files = match?.files ?? [];
  const selected = files.find((file) => file.path === path) ?? files[0];
  const waitingForRepoRoot = vcsStatus.data === null && vcsStatus.error === null;
  const loading = (preview.isPending || waitingForRepoRoot) && !selected;
  const activeTab: SkillDiffTab = showingDraft ? "draft" : kind;
  const options: ReadonlyArray<{ readonly value: SkillDiffTab; readonly label: string }> = hasDraft
    ? [
        { value: "draft", label: gt`Draft` },
        { value: "working-tree", label: gt`Working tree` },
        { value: "branch-range", label: gt`Branch changes` },
      ]
    : [
        { value: "working-tree", label: gt`Working tree` },
        { value: "branch-range", label: gt`Branch changes` },
      ];

  return (
    <Sheet title={gt`Skill diff`} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 16, paddingBottom: bottom, gap: 12 }}
      >
        <SegmentedControl<SkillDiffTab>
          role="tab"
          selected={activeTab}
          onSelect={(value) => {
            setKind(value);
            setPath(null);
          }}
          options={options}
        />
        {showingDraft ? (
          <View className="gap-4">
            {draftDiffs.map((item) => (
              <View key={item.id} className="gap-2 rounded-2xl bg-grouped-card p-3">
                <Text
                  className="font-mono text-xs font-t3-medium text-foreground-muted"
                  numberOfLines={1}
                  ellipsizeMode="middle"
                >
                  {item.heading ? `${item.file} · ${item.heading}` : item.file}
                </Text>
                <UnifiedDiffLines text={item.note} />
              </View>
            ))}
          </View>
        ) : preview.error ? (
          <>
            <Text className="text-danger-foreground">{preview.error}</Text>
            <Button size="compact" label={gt`Retry`} onPress={preview.refresh} />
          </>
        ) : loading ? (
          <AppActivityIndicator />
        ) : (
          <>
            {source?.truncated ? (
              <Text className="text-foreground-muted">{gt`Preview truncated`}</Text>
            ) : null}
            {selected && source ? (
              <>
                <View className="overflow-hidden rounded-2xl bg-grouped-card">
                  {files.map((file) => (
                    <Pressable
                      key={file.path}
                      accessibilityRole="button"
                      accessibilityState={{ selected: selected.path === file.path }}
                      className={cn(
                        "min-h-11 flex-row items-center gap-2 px-3 py-2 active:bg-row-hover",
                        selected.path === file.path && "bg-thread-selected",
                      )}
                      onPress={() => {
                        setKind(kind);
                        setPath(file.path);
                      }}
                    >
                      <Text
                        className="min-w-0 flex-1 font-mono text-sm text-foreground"
                        numberOfLines={2}
                        ellipsizeMode="middle"
                      >
                        {file.path}
                      </Text>
                      <PullRequestDiffStats additions={file.additions} deletions={file.deletions} />
                    </Pressable>
                  ))}
                </View>
                <SkillFilePatch
                  key={JSON.stringify([source.diffHash, kind, selected.path])}
                  environmentId={environmentId}
                  cwd={cwd}
                  source={source}
                  file={selected}
                />
              </>
            ) : !source?.truncated ? (
              <Text className="py-6 text-center text-foreground-muted">{gt`No changes in this skill folder`}</Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}

function SkillFilePatch(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly source: ReviewDiffPreviewSource;
  readonly file: ReviewDiffFileStat;
}) {
  const gt = useGT();
  const messages = useMessages();
  const read = useAtomCommand(reviewEnvironment.diffFileContents, { reportFailure: false });
  const [result, setResult] = useState<Awaited<ReturnType<typeof read>> | null>(null);
  const { environmentId, cwd, source, file } = props;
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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancel the selected file read when the user changes files or closes the sheet.
  useEffect(() => {
    if (result !== null) return;
    const request = new AbortController();
    void load(request.signal).then((response) => {
      if (!request.signal.aborted) setResult(response);
    });
    return () => request.abort();
  }, [result]);

  if (result === null) return <AppActivityIndicator />;
  if (result._tag === "Failure") {
    return (
      <>
        <Text className="text-danger-foreground">
          {formatEnvironmentQueryError(result.cause, messages)}
        </Text>
        <Button size="compact" label={gt`Retry`} onPress={() => setResult(null)} />
      </>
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
    return <Text className="text-foreground-muted">{gt`This file is too large to preview.`}</Text>;
  }
  if (patch.hunks.length === 0)
    return <Text className="text-foreground-muted">{gt`No text changes`}</Text>;
  return (
    <View className="gap-3">
      {patch.hunks.map((hunk) => (
        <View key={hunk.newStart}>
          <Text className="font-mono text-xs text-foreground-muted">
            {`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`}
          </Text>
          {groupPatchLines(hunk.lines).map(({ start, prefix, lines }) => (
            <Text
              key={start}
              className={cn(
                "font-mono text-xs leading-5",
                prefix === "+"
                  ? "text-adaptive-emerald-600-400"
                  : prefix === "-"
                    ? "text-danger-foreground"
                    : "text-foreground",
              )}
            >
              {lines.join("\n")}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

function UnifiedDiffLines(props: { readonly text: string }) {
  return (
    <View className="gap-0.5">
      {groupPatchLines(props.text.split("\n")).map(({ start, prefix, lines }) => (
        <Text
          key={start}
          className={cn(
            "font-mono text-xs leading-5",
            prefix === "+"
              ? "text-adaptive-emerald-600-400"
              : prefix === "-"
                ? "text-danger-foreground"
                : prefix === "@"
                  ? "text-foreground-muted"
                  : "text-foreground",
          )}
        >
          {lines.join("\n")}
        </Text>
      ))}
    </View>
  );
}

function groupPatchLines(lines: readonly string[]) {
  const groups: { start: number; prefix: string; lines: string[] }[] = [];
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
