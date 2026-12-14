import {
  StackActions,
  useFocusEffect,
  useNavigation,
  type StaticScreenProps,
} from "@react-navigation/native";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId, ThreadId, type ProjectId } from "@t3tools/contracts";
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
import { useBarOverlap } from "../../components/ui/useBarInset";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useThreadShells } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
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
import { SkillBadges } from "./SkillListRow";
import {
  buildSkillTestDraft,
  normalizeSkillCitedText,
  pickSkillEditProject,
  type SkillCitationDraft,
} from "./skillCitation";
import { resolveSkillChipTarget, resolveSkillMarkdownLink } from "./skillLinks";
import { skillParamsKey, type SkillParams } from "./skillParams";
import type { SkillCatalogItem } from "./skillTypes";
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
}: SkillParams) {
  const gt = useGT();
  const navigation = useNavigation();
  const goBack = useAndroidWorkspaceBack();
  const top = useBarOverlap();
  const connected = useWorkspaceEnvironments().some(
    (env) => env.environmentId === environmentId && env.connectionState === "connected",
  );
  const target = connected ? EnvironmentId.make(environmentId) : null;
  const catalog = useSkillsCatalog(target);
  const skill =
    initialSummary?.id === skillId
      ? initialSummary
      : resolveSkillChipTarget({
          skillId,
          name: skillName,
          path: skillPath,
          catalogItems: catalog.items,
        });
  const { state, refresh, selectFile } = useSkillDocument({
    environmentId: target,
    skill,
    initialFilePath: initialFile,
  });
  const [citation, setCitation] = useState<SkillCitationDraft | null>(null);
  const editProject = skill && citation ? pickSkillEditProject(skill, catalog.projects) : null;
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
        }),
      );
      return true;
    }
    return false;
  }

  const workspace = skill?.workspace;
  const document = state.status === "ready" || state.status === "error" ? state : null;
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={skill?.name ?? skillName ?? gt`Skill`}
        onBackToList={goBack}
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
              document &&
              (document.supportingFiles.length > 0 ||
                document.activeFilePath !== workspace.skillMdPath) ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
                >
                  <Chip
                    label={fileBasename(workspace.skillMdPath)}
                    selected={document.activeFilePath === workspace.skillMdPath}
                    onPress={() => selectFile(workspace.skillMdPath)}
                  />
                  {document.supportingFiles.map((file) => (
                    <Chip
                      key={file.relativePath}
                      label={file.skillRelativePath}
                      selected={document.activeFilePath === file.relativePath}
                      onPress={() => selectFile(file.relativePath)}
                    />
                  ))}
                </ScrollView>
              ) : null}
            </View>
          ) : null}
          {target && workspace && state.status === "ready" ? (
            <>
              {state.truncated ? (
                <Text className="px-4 py-1 text-foreground-muted">{gt`Preview truncated`}</Text>
              ) : null}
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
            </>
          ) : (
            <NativeScrollView className="flex-1" contentContainerStyle={{ padding: 20, gap: 14 }}>
              {!connected ? (
                <EmptyState
                  variant="plain"
                  title={gt`Environment offline`}
                  detail={gt`Reconnect to read this skill.`}
                />
              ) : state.status === "loading" || (state.status === "idle" && catalog.isLoading) ? (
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
        </View>
      </ScreenContent>
      {citation && skill && target ? (
        <ReaderCitation
          environmentId={target}
          sourceThreadId={sourceThreadId}
          skill={skill}
          citation={citation}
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
  readonly onClose: () => void;
  readonly onNewThread: ((markdown: string) => void) | null;
}) {
  const openThread = useOpenLinkedThread();
  const threads = useThreadShells();
  const { environmentId, sourceThreadId } = props;
  const source = sourceThreadId
    ? threads.find(
        (thread) => thread.environmentId === environmentId && thread.id === sourceThreadId,
      )
    : null;
  return (
    <SkillCitationSheet
      skill={props.skill}
      citation={props.citation}
      sourceThread={source ? { id: source.id, title: source.title } : null}
      canQuoteInNewThread={props.onNewThread !== null}
      onClose={props.onClose}
      onQuoteInThread={(threadId, markdown) => {
        const key = scopedThreadKey(environmentId, ThreadId.make(threadId));
        fillDraft(key, mergeQuotedTextIntoDraft(getComposerDraftSnapshot(key).text, markdown));
        props.onClose();
        openThread({ environmentId, threadId });
      }}
      onQuoteInNewThread={(markdown) => props.onNewThread?.(markdown)}
    />
  );
}
