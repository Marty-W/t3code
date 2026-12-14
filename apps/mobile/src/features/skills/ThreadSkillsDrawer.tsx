import { LegendList } from "@legendapp/list/react-native";
import { resolveSkillForProvider } from "@t3tools/client-runtime/skills/list-state";
import {
  buildNextSkillToolOverrides,
  extractInvokedThreadSkills,
  filterToolsForProvider,
  findThreadSkillTool,
  formatDrawerSectionQuote,
  formatWholeSkillReference,
  insertDrawerSnippetIntoDraft,
  mergeInvokedThreadSkills,
  mergePendingSkillOverrides,
  orderThreadDrawerSkills,
  providerEnforcesSkillOverrides,
  pruneConvergedSkillOverrides,
  resolveSkillForThreadWorkspace,
  resolveThreadSkillName,
  type InvokedThreadSkills,
  type PendingSkillOverride,
} from "@t3tools/client-runtime/skills/thread-drawer";
import {
  parseSkillMarkdownSections,
  SKILL_OVERVIEW_HEADING,
} from "@t3tools/client-runtime/skills/tweak";
import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import type {
  AgentToolsSkill,
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  ThreadToolOverrides,
} from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { use, useEffect, useEffectEvent, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetPane } from "../../components/ui/SheetPane";
import { ThemedSwitch } from "../../components/ui/ThemedSwitch";
import { useBarOverlap, useSheetContentBottomInset } from "../../components/ui/useBarInset";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { orchestrationEnvironment } from "../../state/orchestration";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  getComposerDraftSnapshot,
  rememberComposerDraftSelection,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import { SkillBadges } from "./SkillListRow";
import { useSkillDocument } from "./useSkillDocument";
import { useSkillsCatalog } from "./useSkillsCatalog";

export function ThreadSkillsDrawer(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly composerDraftKey?: string | null;
  readonly projectId: ProjectId;
  readonly threadCwd: string | null;
  readonly providerId: ProviderInstanceId | null;
  readonly driverKind: ProviderDriverKind | null | undefined;
  readonly toolOverrides: ThreadToolOverrides | undefined;
  readonly turnItems?: readonly ThreadStructureTurnItem[];
  readonly canOperate: boolean;
  readonly onOpenFullReader: (skill: SkillCatalogItem) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const top = useBarOverlap();
  const bottom = useSheetContentBottomInset();
  const closeSheet = use(InspectorSheetContext);
  const { environmentId, threadId, projectId, providerId, threadCwd, toolOverrides } = props;
  const catalog = useSkillsCatalog(environmentId);
  const tools = useEnvironmentQuery(
    serverEnvironment.toolsList({ environmentId, input: { projectId, threadId } }),
  );
  const save = useAtomCommand(threadEnvironment.setToolOverrides, { reportFailure: false });
  const loadTranscript = useAtomCommand(orchestrationEnvironment.threadTranscript, {
    reportFailure: false,
  });
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<SkillCatalogItem | null>(null);
  const [transcriptInvoked, setTranscriptInvoked] = useState<{
    readonly key: string;
    readonly invoked: InvokedThreadSkills | null;
  } | null>(null);
  const transcriptKey = scopedThreadKey(environmentId, threadId);
  const fetchTranscript = useEffectEvent((signal: AbortSignal) =>
    loadTranscript({ environmentId, input: { threadId } }, { signal }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch full thread transcript once while the drawer is open so deferred earlier tool calls are scanned for invoked skills.
  useEffect(() => {
    const controller = new AbortController();
    void fetchTranscript(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      const invoked =
        result._tag === "Success"
          ? extractInvokedThreadSkills(result.value.items.map((entry) => entry.item))
          : null;
      setTranscriptInvoked({ key: transcriptKey, invoked });
    });
    return () => controller.abort();
  }, [transcriptKey]);
  const loadingTranscript = transcriptInvoked?.key !== transcriptKey;
  const [overrideSync, setOverrideSync] = useState<{
    readonly server: ThreadToolOverrides | undefined;
    readonly pending: Readonly<Record<string, PendingSkillOverride>>;
  }>({ server: toolOverrides, pending: {} });
  const pendingOverrides =
    overrideSync.server === toolOverrides
      ? overrideSync.pending
      : pruneConvergedSkillOverrides(toolOverrides, overrideSync.pending);
  if (overrideSync.server !== toolOverrides) {
    setOverrideSync({ server: toolOverrides, pending: pendingOverrides });
  }
  const effectiveToolOverrides = mergePendingSkillOverrides(toolOverrides, pendingOverrides);
  const enforced = providerEnforcesSkillOverrides(props.driverKind);
  const providerTools = filterToolsForProvider(tools.data?.skills, providerId);

  async function toggle(tool: AgentToolsSkill, nextEnabled: boolean) {
    if (saving || !enforced || !props.canOperate) return;
    const nextOverrides = buildNextSkillToolOverrides({
      current: effectiveToolOverrides,
      skillName: tool.name,
      nextEnabled,
      settingsEnabled: tool.settingsEnabled,
    });
    setSaving(true);
    const result = await save({
      environmentId,
      input: {
        threadId,
        toolOverrides: nextOverrides,
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      Dialog.alert(
        gt`Could not save settings`,
        formatEnvironmentQueryError(result.cause, messages),
      );
      return;
    }
    const key = tool.name.toLowerCase();
    const pendingValue = nextEnabled === tool.settingsEnabled ? null : nextEnabled;
    setOverrideSync((current) => ({
      server: current.server,
      pending: pruneConvergedSkillOverrides(current.server, {
        ...current.pending,
        [key]: { skillName: tool.name, value: pendingValue },
      }),
    }));
  }

  function insert(snippet: string) {
    const key = props.composerDraftKey ?? scopedThreadKey(environmentId, threadId);
    const text = insertDrawerSnippetIntoDraft(getComposerDraftSnapshot(key).text, snippet);
    setComposerDraftText(key, text);
    rememberComposerDraftSelection(key, text, { start: text.length, end: text.length });
    closeSheet?.();
  }

  if (selection) {
    const catalogSkill = catalog.items.find((item) => item.id === selection.id) ?? selection;
    const skill = resolveSkillForThreadWorkspace({
      skill: catalogSkill,
      providers: catalog.providers,
      providerId,
      projectId,
      threadCwd,
    });
    const detailTool = findThreadSkillTool(skill, providerId, providerTools);
    const providerSkillName = resolveThreadSkillName(skill, providerId, detailTool);
    const open = () => props.onOpenFullReader(skill);
    return (
      <DrawerSkillDetail
        environmentId={environmentId}
        skill={skill}
        providerSkillName={providerSkillName}
        onBack={() => setSelection(null)}
        onOpen={() => (closeSheet ? closeSheet(open) : open())}
        onInsert={insert}
      />
    );
  }

  const enabled = new Map(
    Object.entries(effectiveToolOverrides?.skills ?? {}).map(([name, value]) => [
      name.toLowerCase(),
      value,
    ]),
  );
  const disabledSkillNames = new Set<string>();
  for (const [name, value] of enabled.entries()) {
    if (value === false) disabledSkillNames.add(name);
  }
  for (const tool of providerTools) {
    const key = tool.name.toLowerCase();
    if ((enabled.get(key) ?? tool.settingsEnabled) === false) disabledSkillNames.add(key);
  }
  const liveInvokedSkills = extractInvokedThreadSkills(props.turnItems ?? []);
  const invokedSkills = mergeInvokedThreadSkills(
    transcriptInvoked?.key === transcriptKey ? transcriptInvoked.invoked : null,
    liveInvokedSkills,
  );
  const { active, other } = orderThreadDrawerSkills({
    items: catalog.items,
    providerId,
    projectId,
    threadCwd,
    toolSkillNames: new Set(providerTools.map((tool) => tool.name.toLowerCase())),
    disabledSkillNames,
    invokedSkills,
    query,
  });

  return (
    <SheetPane>
      <AppBar title={gt`Skills`} />
      <ScreenContent insetHorizontal>
        <View className="flex-1" style={{ paddingTop: top }}>
          <TextInput
            accessibilityLabel={gt`Search skills`}
            placeholder={gt`Search skills`}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
            className="mx-4 my-2 min-h-11 rounded-xl bg-grouped-card px-3 text-base text-foreground placeholder:text-foreground-muted"
          />
          {!enforced && props.driverKind ? (
            <Text className="px-4 pb-2 text-sm text-foreground-muted">
              {gt`This provider can’t mute skills for individual threads.`}
            </Text>
          ) : null}
          <LegendList
            data={[...active, ...other]}
            extraData={{
              activeCount: active.length,
              providerTools,
              enabled,
              enforced,
              saving,
              providerId,
              canOperate: props.canOperate,
            }}
            keyExtractor={(item) => item.id}
            estimatedItemSize={78}
            renderScrollComponent={NativeScrollView}
            contentContainerStyle={{ paddingBottom: bottom }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            ListHeaderComponent={
              other.length > 0 && active.length === 0 && !query.trim() && !catalog.isLoading ? (
                <View className="px-4 pt-3 pb-1">
                  <Text
                    accessibilityRole="header"
                    className="text-sm font-t3-medium text-foreground-muted"
                  >
                    {gt`Invoked in this thread`}
                  </Text>
                  {loadingTranscript ? (
                    <View className="items-start pt-2">
                      <AppActivityIndicator size="small" />
                    </View>
                  ) : (
                    <Text className="pt-1 text-sm text-foreground-muted">
                      {gt`No skills invoked in this thread yet.`}
                    </Text>
                  )}
                </View>
              ) : null
            }
            ListEmptyComponent={
              catalog.isLoading ? (
                <AppActivityIndicator />
              ) : (
                <Text className="p-4 text-center text-foreground-muted">
                  {catalog.error ?? (query.trim() ? gt`No matching skills` : gt`No skills yet`)}
                </Text>
              )
            }
            renderItem={({ item, index }) => {
              const tool = findThreadSkillTool(item, providerId, providerTools);
              return (
                <View>
                  {index === 0 || index === active.length ? (
                    <Text
                      accessibilityRole="header"
                      className="px-4 pt-4 pb-1 text-sm font-t3-medium text-foreground-muted"
                    >
                      {index < active.length ? gt`Invoked in this thread` : gt`All skills`}
                    </Text>
                  ) : null}
                  <View className="flex-row items-center gap-2 border-b border-border-subtle pr-4">
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setSelection(item)}
                      className="min-w-0 flex-1 gap-1.5 py-3 pl-4 active:bg-row-hover"
                    >
                      <Text className="text-base font-t3-medium text-foreground" numberOfLines={1}>
                        {item.name}
                      </Text>
                      <SkillBadges
                        item={resolveSkillForProvider(item, providerId ?? "all")}
                        textClassName="text-foreground-muted"
                      />
                    </Pressable>
                    {enforced && props.canOperate && tool ? (
                      <ThemedSwitch
                        accessibilityLabel={item.name}
                        value={enabled.get(tool.name.toLowerCase()) ?? tool.settingsEnabled}
                        disabled={saving}
                        onValueChange={(value) => void toggle(tool, value)}
                      />
                    ) : null}
                  </View>
                </View>
              );
            }}
          />
        </View>
      </ScreenContent>
    </SheetPane>
  );
}

function DrawerSkillDetail(props: {
  readonly environmentId: EnvironmentId;
  readonly skill: SkillCatalogItem;
  readonly providerSkillName: string;
  readonly onBack: () => void;
  readonly onOpen: () => void;
  readonly onInsert: (snippet: string) => void;
}) {
  const gt = useGT();
  const bottom = useSheetContentBottomInset();
  const { environmentId, skill, onInsert } = props;
  const { state, refresh } = useSkillDocument({ environmentId, skill });
  return (
    <SheetPane>
      <AppBar title={skill.name} onBack={props.onBack} />
      <ScreenContent insetHorizontal>
        <NativeScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ padding: 16, paddingBottom: bottom, gap: 12 }}
        >
          {skill.description ? (
            <Text className="text-base text-foreground">{skill.description}</Text>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            <Button
              size="compact"
              tone="primary"
              label={gt`Drop skill into composer`}
              onPress={() => onInsert(formatWholeSkillReference(skill, props.providerSkillName))}
            />
            <Button size="compact" label={gt`Open full reader`} onPress={props.onOpen} />
          </View>
          {state.status === "loading" ? <AppActivityIndicator /> : null}
          {state.status === "metadata-only" ? (
            <Text className="text-foreground-muted">{gt`Only metadata is available. This skill is outside your project workspaces.`}</Text>
          ) : null}
          {state.status === "error" ? (
            <>
              <Text className="text-danger-foreground">{state.message}</Text>
              <Button size="compact" label={gt`Retry`} onPress={refresh} />
            </>
          ) : null}
          {state.status === "ready" ? (
            <>
              {state.truncated ? (
                <Text className="text-foreground-muted">{gt`Preview truncated`}</Text>
              ) : null}
              {parseSkillMarkdownSections(state.body).map((section) => (
                <Pressable
                  key={section.id}
                  accessibilityRole="button"
                  accessibilityHint={gt`Quote this section in the composer`}
                  className="gap-1.5 rounded-2xl bg-grouped-card p-4 active:opacity-70"
                  onPress={() =>
                    onInsert(
                      formatDrawerSectionQuote({
                        skill,
                        filePath: state.activeFilePath,
                        heading: section.heading,
                        body: section.body,
                      }),
                    )
                  }
                >
                  <Text className="text-base font-t3-medium text-foreground">
                    {section.id === "overview" && section.heading === SKILL_OVERVIEW_HEADING
                      ? gt`Overview`
                      : section.heading}
                  </Text>
                  <Text className="text-sm leading-5 text-foreground-muted" numberOfLines={4}>
                    {section.body}
                  </Text>
                </Pressable>
              ))}
            </>
          ) : null}
        </NativeScrollView>
      </ScreenContent>
    </SheetPane>
  );
}
