import { useAtomValue } from "@effect/atom-react";
import {
  StackActions,
  useFocusEffect,
  useNavigation,
  type StaticScreenProps,
} from "@react-navigation/native";
import {
  buildSkillTestDraft,
  normalizeSkillCitedText,
  pickSkillEditProject,
  type SkillCitationDraft,
} from "@t3tools/client-runtime/skills/citation";
import {
  resolveSkillChipTarget,
  resolveSkillLinkTargetPath,
  resolveSkillMarkdownLink,
} from "@t3tools/client-runtime/skills/links";
import {
  skillChipParams,
  skillParamsKey,
  type SkillParams,
} from "@t3tools/client-runtime/skills/params";
import {
  buildSkillIterationPrompt,
  collectEffectiveSkillQueue,
} from "@t3tools/client-runtime/skills/tweak";
import {
  clearSkillReviewQueue,
  skillReviewQueueAtom,
  upsertSkillReviewNote,
} from "@t3tools/client-runtime/skills/tweak-store";
import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import {
  AuthFilesystemReadScope,
  EnvironmentId,
  ThreadId,
  type ProjectId,
} from "@t3tools/contracts";
import { fileBasename } from "@t3tools/shared/path";
import { useGT } from "gt-react-native";
import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import * as Dialog from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { uuidv4 } from "../../lib/uuid";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { appAtomRegistry } from "../../state/atom-registry";
import { useThreadShells } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  createNewTaskDraft,
  getComposerDraftSnapshot,
  rememberComposerDraftSelection,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { FileMarkdownPreview } from "../files/FileMarkdownPreview";
import { mergeQuotedTextIntoDraft } from "../issues/issueCitation";
import { useAndroidWorkspaceBack } from "../layout/workspace/useAndroidWorkspaceNavigation";
import { useOpenLinkedThread } from "../threads/useOpenLinkedThread";
import { SkillCitationSheet } from "./SkillCitationSheet";
import { SkillDiffSheet } from "./SkillDiffSheet";
import { SkillFullTextPane } from "./SkillFullTextPane";
import { SkillBadges } from "./SkillListRow";
import { SkillReviewFooter } from "./SkillReviewFooter";
import { SkillTweakPane } from "./SkillTweakPane";
import { useSkillDocument } from "./useSkillDocument";
import { useSkillsCatalog } from "./useSkillsCatalog";

function fillDraft(draftKey: string, text: string) {
  setComposerDraftText(draftKey, text);
  rememberComposerDraftSelection(draftKey, text, { start: text.length, end: text.length });
}

export function SkillRouteScreen({ route }: StaticScreenProps<SkillParams>) {
  return <SkillReader key={skillParamsKey(route.params)} {...route.params} />;
}

function SkillReader({
  environmentId,
  skillId,
  skillName,
  skillPath,
  initialSummary,
  initialFile,
  sourceThreadId,
  sourceProjectId,
}: SkillParams) {
  const gt = useGT();
  const navigation = useNavigation();
  const goBack = useAndroidWorkspaceBack();
  const top = useBarOverlap();
  const connected = useWorkspaceEnvironments().some(
    (env) => env.environmentId === environmentId && env.connectionState === "connected",
  );
  const target = connected ? EnvironmentId.make(environmentId) : null;
  const canReadFiles = useEnvironmentScope(target, AuthFilesystemReadScope);
  const [diffOpen, setDiffOpen] = useState(false);
  const catalog = useSkillsCatalog(target);
  const skill =
    initialSummary?.id === skillId
      ? initialSummary
      : resolveSkillChipTarget({
          skillId,
          name: skillName,
          path: skillPath,
          preferredProjectId: sourceProjectId,
          catalogItems: catalog.items,
        });
  const { state, refresh, selectFile } = useSkillDocument({
    environmentId: target,
    skill,
    initialFilePath: initialFile,
  });
  const [citation, setCitation] = useState<SkillCitationDraft | null>(null);
  const [mode, setMode] = useState<"read" | "tweak" | "fulltext">("read");
  const queueKey = skillParamsKey({ environmentId, skillId: skill?.id ?? skillId });
  const queue = useAtomValue(skillReviewQueueAtom(queueKey));
  const editProject = skill ? pickSkillEditProject(skill, catalog.projects) : null;
  const openScratch = useAtomCommand(projectEnvironment.openScratch, { reportFailure: false });
  const [pending, setPending] = useState<AbortController | null>(null);
  useFocusEffect(useCallback(() => () => pending?.abort(), [pending]));

  function openDraft(projectId: ProjectId, text: string) {
    if (!target) return;
    const draftId = createNewTaskDraft({ environmentId: target, projectId });
    fillDraft(draftId, text);
    setCitation(null);
    navigation.dispatch(
      StackActions.push("Thread", { draft: { draftId, environmentId, projectId } }),
    );
  }

  async function testSkill() {
    if (!target || !skill || pending) return;
    const request = new AbortController();
    setPending(request);
    const result = await openScratch(
      { environmentId: target, input: {} },
      { signal: request.signal },
    );
    setPending(null);
    if (request.signal.aborted || (result._tag === "Failure" && isAtomCommandInterrupted(result)))
      return;
    const draft = buildSkillTestDraft(
      skill,
      result._tag === "Success" ? result.value.id : null,
      catalog.projects,
    );
    if (draft) openDraft(draft.projectId, draft.text);
    else Dialog.alert(gt`No projects available`, gt`No project is available on this machine.`);
  }

  function openCitation(selectedText: string) {
    if (state.status !== "ready") return;
    const text = normalizeSkillCitedText(selectedText);
    if (!text) return;
    const filePath = state.activeFilePath;
    const file = state.supportingFiles.find((entry) => entry.relativePath === filePath);
    setCitation({ text, filePath, fileLabel: file?.skillRelativePath ?? fileBasename(filePath) });
  }

  function openLink(href: string) {
    if (state.status !== "ready") return false;
    const resolved = resolveSkillMarkdownLink({
      href,
      skill: state.skill,
      activeFilePath: state.activeFilePath,
      supportingFiles: state.supportingFiles,
      catalogItems: catalog.items,
    });
    if (resolved.kind === "supporting-file") {
      selectFile(resolved.relativePath);
      return true;
    }
    if (resolved.kind === "skill") {
      navigation.dispatch(
        StackActions.push("Skill", {
          environmentId,
          skillId: resolved.skill.id,
          initialSummary: resolved.skill,
          initialFile: resolved.initialFile,
          sourceThreadId,
          sourceProjectId,
        }),
      );
      return true;
    }
    if (catalog.isLoading) {
      const targetPath = resolveSkillLinkTargetPath({
        href,
        skill: state.skill,
        activeFilePath: state.activeFilePath,
      });
      if (targetPath && /(?:^|\/)skill\.md$/i.test(targetPath)) {
        const siblingName = fileBasename(targetPath.replace(/\/skill\.md$/i, ""));
        navigation.dispatch(
          StackActions.push(
            "Skill",
            skillChipParams(
              environmentId,
              { name: siblingName, path: targetPath },
              sourceThreadId,
              sourceProjectId,
            ),
          ),
        );
        return true;
      }
    }
    return false;
  }

  const workspace = skill?.workspace;
  const loadedSkillFrontmatter =
    state.status === "ready" || state.status === "loading" || state.status === "error"
      ? state.skillFrontmatter
      : undefined;
  const original = loadedSkillFrontmatter ?? skill;
  const originalDescription = original?.description ?? "";
  const originalInvoke = original?.invoke ?? "auto";
  const effectiveQueue = workspace
    ? collectEffectiveSkillQueue({
        queue,
        skillMdPath: workspace.skillMdPath,
        originalDescription,
        originalInvoke,
      })
    : [];

  function iterate() {
    if (!target || !skill || !workspace) return;
    const owningProject = catalog.projects.find(
      (project) => !project.archivedAt && project.id === workspace.projectId,
    );
    if (!owningProject) {
      Dialog.alert(gt`No projects available`, gt`No project is available on this machine.`);
      return;
    }
    const prompt = buildSkillIterationPrompt({
      skill,
      skillMdPath: workspace.skillMdPath,
      projectWorkspaceRoot: owningProject.workspaceRoot,
      notes: effectiveQueue,
    });
    openDraft(owningProject.id, prompt);
    clearSkillReviewQueue(appAtomRegistry, queueKey);
  }

  const supportingFiles =
    state.status === "ready" || state.status === "error"
      ? state.supportingFiles
      : state.status === "loading"
        ? (state.supportingFiles ?? [])
        : [];
  const activeFile =
    state.status === "ready" || state.status === "error" || state.status === "loading"
      ? state.activeFilePath
      : null;
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={skill?.name ?? skillName ?? gt`Skill`}
        onBackToList={goBack}
        menus={[
          {
            title: gt`More actions`,
            icon: "ellipsis.circle",
            items: [
              {
                id: "diff",
                title: gt`Diff`,
                icon: "file.diff",
                disabled: !workspace || !canReadFiles,
                onPress: () => setDiffOpen(true),
              },
            ],
          },
        ]}
        actions={
          skill && target
            ? [
                {
                  icon: "play",
                  accessibilityLabel: gt`Test skill`,
                  loading: pending !== null,
                  disabled: pending !== null,
                  onPress: () => void testSkill(),
                },
              ]
            : []
        }
      />
      <ScreenContent surface="screen">
        <View className="flex-1" style={{ paddingTop: top }}>
          {skill ? (
            <View className="gap-2 border-b border-border-subtle py-3">
              <View className="flex-row flex-wrap items-center gap-1.5 px-4">
                <SkillBadges item={skill} textClassName="text-foreground-muted" showTypedBytes />
                {skill.origin === "t3-pstack" ? (
                  <Text className="rounded-md border border-border-subtle px-1.5 py-0.5 text-xs text-foreground-muted">{gt`forks on edit`}</Text>
                ) : null}
              </View>
              <Text
                selectable
                numberOfLines={1}
                ellipsizeMode="middle"
                className="px-4 font-mono text-xs text-foreground-muted"
              >
                {skill.rawPath}
              </Text>
              {workspace &&
              activeFile &&
              (supportingFiles.length > 0 || activeFile !== workspace.skillMdPath) ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
                >
                  <Chip
                    label={fileBasename(workspace.skillMdPath)}
                    selected={activeFile === workspace.skillMdPath}
                    onPress={() => selectFile(workspace.skillMdPath)}
                  />
                  {supportingFiles.map((file) => (
                    <Chip
                      key={file.relativePath}
                      label={file.skillRelativePath}
                      selected={activeFile === file.relativePath}
                      onPress={() => selectFile(file.relativePath)}
                    />
                  ))}
                </ScrollView>
              ) : null}
              {workspace && state.status === "ready" ? (
                <SegmentedControl<"read" | "tweak" | "fulltext">
                  className="mx-4"
                  role="tab"
                  selected={mode}
                  onSelect={setMode}
                  options={[
                    { value: "read", label: gt({ context: "verb, read a skill" })`Read` },
                    { value: "tweak", label: gt({ context: "verb, adjust a skill" })`Tweak` },
                    { value: "fulltext", label: gt`Full text` },
                  ]}
                />
              ) : null}
            </View>
          ) : null}
          {target && workspace && state.status === "ready" ? (
            <>
              {state.truncated ? (
                <Text className="px-4 py-1 text-foreground-muted">{gt`Preview truncated`}</Text>
              ) : null}
              {mode === "tweak" ? (
                <SkillTweakPane
                  queueKey={queueKey}
                  queue={queue}
                  enabled={skill.enabled}
                  originalDescription={originalDescription}
                  originalInvoke={originalInvoke}
                  currentTotalAutoBytes={catalog.summary.totalAutoDescBytes}
                  activeFilePath={state.activeFilePath}
                  activeBody={state.body}
                  truncated={state.truncated}
                  onOpenFullText={() => setMode("fulltext")}
                />
              ) : mode === "fulltext" ? (
                <SkillFullTextPane
                  queueKey={queueKey}
                  queue={queue}
                  skillMdPath={workspace.skillMdPath}
                  activeFilePath={state.activeFilePath}
                  originalContents={state.contents}
                  truncated={state.truncated}
                />
              ) : (
                <FileMarkdownPreview
                  cwd={workspace.cwd}
                  environmentId={target}
                  relativePath={state.activeFilePath}
                  markdown={state.contents}
                  threadId={null}
                  citeLabel={gt({ context: "verb, cite selected text" })`Cite`}
                  onCiteText={openCitation}
                  onLinkPress={openLink}
                  onRefresh={refresh}
                />
              )}
            </>
          ) : (
            <NativeScrollView className="flex-1" contentContainerStyle={{ padding: 20, gap: 14 }}>
              {!connected ? (
                <EmptyState
                  variant="plain"
                  title={gt`Environment offline`}
                  detail={gt`Reconnect to read this skill.`}
                />
              ) : state.status === "loading" ||
                ((state.status === "idle" || state.status === "metadata-only") &&
                  catalog.isLoading) ? (
                <AppActivityIndicator />
              ) : state.status === "metadata-only" ? (
                <>
                  {skill?.description ? (
                    <Text selectable className="text-base text-foreground">
                      {skill.description}
                    </Text>
                  ) : null}
                  <Text className="text-foreground-muted">{gt`Only metadata is available. This skill is outside your project workspaces.`}</Text>
                </>
              ) : (
                <EmptyState
                  variant="plain"
                  title={gt`Could not load skill`}
                  detail={
                    state.status === "error"
                      ? state.message
                      : (catalog.error ?? gt`This skill is not in the catalog.`)
                  }
                  actionLabel={gt`Retry`}
                  onAction={state.status === "error" ? refresh : catalog.refresh}
                />
              )}
            </NativeScrollView>
          )}
          {effectiveQueue.length > 0 ? (
            <SkillReviewFooter
              queueKey={queueKey}
              notes={effectiveQueue}
              triggerDraft={queue.triggerDraft}
              onIterate={iterate}
              disabled={!target || state.status === "loading"}
            />
          ) : null}
        </View>
      </ScreenContent>
      {diffOpen && workspace && target && canReadFiles ? (
        <SkillDiffSheet
          environmentId={target}
          workspace={workspace}
          draftNotes={effectiveQueue}
          onClose={() => setDiffOpen(false)}
        />
      ) : null}
      {citation && skill && target ? (
        <ReaderCitation
          environmentId={target}
          sourceThreadId={sourceThreadId}
          skill={skill}
          citation={citation}
          onQueueAnnotation={(note) =>
            upsertSkillReviewNote(appAtomRegistry, queueKey, {
              id: `annotation:${uuidv4()}`,
              source: "annotation",
              file: citation.filePath,
              quote: citation.text,
              note: note.trim() || gt`Review this passage`,
            })
          }
          onClose={() => setCitation(null)}
          onNewThread={editProject ? (markdown) => openDraft(editProject.id, markdown) : null}
        />
      ) : null}
    </View>
  );
}

function ReaderCitation(props: {
  readonly environmentId: EnvironmentId;
  readonly sourceThreadId?: string;
  readonly skill: SkillCatalogItem;
  readonly citation: SkillCitationDraft;
  readonly onQueueAnnotation: (note: string) => void;
  readonly onClose: () => void;
  readonly onNewThread: ((markdown: string) => void) | null;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const openThread = useOpenLinkedThread();
  const threads = useThreadShells();
  const { environmentId, sourceThreadId } = props;
  const source = sourceThreadId
    ? threads.find(
        (thread) => thread.environmentId === environmentId && thread.id === sourceThreadId,
      )
    : null;
  const sourceThread = sourceThreadId
    ? { id: sourceThreadId, title: source?.title || gt`Current thread` }
    : null;
  return (
    <SkillCitationSheet
      skill={props.skill}
      citation={props.citation}
      onQueueAnnotation={props.onQueueAnnotation}
      sourceThread={sourceThread}
      canQuoteInNewThread={props.onNewThread !== null}
      onClose={props.onClose}
      onQuoteInThread={(threadId, markdown) => {
        const key = scopedThreadKey(environmentId, ThreadId.make(threadId));
        fillDraft(key, mergeQuotedTextIntoDraft(getComposerDraftSnapshot(key).text, markdown));
        props.onClose();
        const routes = navigation.getState()?.routes ?? [];
        const existingIndex = routes.findLastIndex((route) => {
          const params = route.params as
            | { readonly environmentId?: unknown; readonly threadId?: unknown }
            | undefined;
          return (
            route.name === "Thread" &&
            params?.environmentId === String(environmentId) &&
            params?.threadId === threadId
          );
        });
        if (existingIndex >= 0 && existingIndex < routes.length - 1) {
          navigation.dispatch(StackActions.pop(routes.length - 1 - existingIndex));
          return;
        }
        openThread({ environmentId, threadId });
      }}
      onQuoteInNewThread={(markdown) => props.onNewThread?.(markdown)}
    />
  );
}
