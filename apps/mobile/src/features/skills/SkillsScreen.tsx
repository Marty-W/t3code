import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import {
  buildNewSkillDraftPrompt,
  pickNewSkillProject,
} from "@t3tools/client-runtime/skills/authoring";
import {
  DEFAULT_SKILL_LIST_FILTER,
  filterSkillsCatalog,
  formatSkillByteSummary,
  type SkillInvokeFilter,
  type SkillListFilter,
  type SkillOriginFilter,
  type SkillProviderFilter,
} from "@t3tools/client-runtime/skills/list-state";
import { isSelectedSkillRow, skillParamsKey } from "@t3tools/client-runtime/skills/params";
import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { Keyboard, ScrollView, View } from "react-native";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import type { AppBarAction } from "../../components/ui/AppBar.types";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { EmptyState } from "../../components/ui/EmptyState";
import { RefreshControl } from "../../components/ui/RefreshControl";
import { useContentBottomInset, useContentTopInset } from "../../components/ui/useBarInset";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import {
  createNewTaskDraft,
  rememberComposerDraftSelection,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { ListFilterMenu } from "../layout/workspace/ListFilterMenu";
import { useSearchScrollRestoration } from "../layout/workspace/useSearchScrollRestoration";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import type { PullRequestFilterMenu } from "../pull-requests/PullRequestListFilters";
import { SkillListRow, SKILL_ORIGIN_LABELS } from "./SkillListRow";
import { useSkillsCatalog } from "./useSkillsCatalog";

function choice(id: string, title: string, selected: boolean) {
  return { id, title, state: selected ? ("on" as const) : ("off" as const) };
}

export function SkillsScreen(props: {
  readonly sidebar?: boolean;
  readonly selectedSkillKey?: string | null;
  readonly renderFrame?: (
    filters: PullRequestFilterMenu,
    list: ReactNode,
    actions: readonly AppBarAction[],
  ) => ReactNode;
}) {
  const gt = useGT();
  const messages = useMessages();
  const workspace = useWorkspaceTabControls()!;
  const tab = useWorkspaceTabsSelector((state) => state.tabs.skills)!;
  const { openWorkspaceTab } = useAdaptiveWorkspaceLayout();
  const selectDetail = useSelectWorkspaceDetail();
  const connected = useWorkspaceEnvironments().filter((env) => env.connectionState === "connected");
  const [chosenEnvironment, setEnvironment] = useState<EnvironmentId | null>(null);
  const active =
    connected.find((env) => env.environmentId === chosenEnvironment) ??
    connected.find(({ environmentId }) =>
      props.selectedSkillKey?.startsWith(skillParamsKey({ environmentId, skillId: "" })),
    ) ??
    connected[0];
  const activeEnvironmentId = active?.environmentId ?? null;
  const catalog = useSkillsCatalog(activeEnvironmentId);
  const [origin, setOrigin] = useState<SkillOriginFilter>("all");
  const [invoke, setInvoke] = useState<SkillInvokeFilter>("all");
  const [chosenProvider, setProvider] = useState<SkillProviderFilter>("all");
  const providers = catalog.summary.byProvider;
  const provider =
    providers.find((entry) => entry.providerId === chosenProvider)?.providerId ?? "all";
  const providerLabels = new Map(
    catalog.providers.map((entry) => [entry.instanceId, entry.displayName ?? entry.instanceId]),
  );
  const filter: SkillListFilter = { query: tab.query, origin, invoke, provider };
  const items = filterSkillsCatalog(catalog.items, filter);
  const summary = formatSkillByteSummary(catalog.summary, provider, messages);
  const projects = catalog.projects.filter((project) => !project.archivedAt);
  const newSkill = (preferredProjectId?: ProjectId) => {
    const project = pickNewSkillProject(projects, preferredProjectId);
    if (!activeEnvironmentId || !project) return;
    Keyboard.dismiss();
    const target = { environmentId: activeEnvironmentId, projectId: project.id };
    const draftId = createNewTaskDraft(target);
    const prompt = buildNewSkillDraftPrompt({ project });
    setComposerDraftText(draftId, prompt);
    rememberComposerDraftSelection(draftId, prompt, { start: prompt.length, end: prompt.length });
    selectDetail({ name: "Thread", params: { draft: { draftId, ...target } } });
  };
  const createAction: AppBarAction = {
    icon: "plus",
    accessibilityLabel: gt`New skill`,
    disabled: projects.length === 0,
    onPress: () => newSkill(),
  };
  const selectSkill = (item: SkillCatalogItem) => {
    if (!activeEnvironmentId) return;
    Keyboard.dismiss();
    selectDetail({
      name: "Skill",
      params: { environmentId: activeEnvironmentId, skillId: item.id, initialSummary: item },
    });
  };

  const top = useContentTopInset();
  const bottom = useContentBottomInset();
  const listRef = useRef<LegendListRef>(null);
  const [initialOffset] = useState(() => workspace.getScrollOffset("skills"));
  const scrollTo = (offset: number) => {
    void listRef.current?.scrollToOffset({ offset: offset - top, animated: false });
  };
  useSearchScrollRestoration(tab.searchMode, () => scrollTo(tab.scrollOffset));

  const originOptions = (Object.keys(SKILL_ORIGIN_LABELS) as SkillOriginFilter[]).map((value) =>
    choice(`origin:${value}`, messages(SKILL_ORIGIN_LABELS[value]), origin === value),
  );
  const invocationLabels = { all: gt`All`, auto: gt`Auto`, typed: gt`Typed` };
  const invokeOptions = Object.entries(invocationLabels).map(([value, title]) =>
    choice(`invoke:${value}`, title, invoke === value),
  );
  const providerOptions = [
    choice("provider:all", gt`All providers`, provider === "all"),
    ...providers.map(({ providerId }) =>
      choice(
        `provider:${providerId}`,
        providerLabels.get(providerId) ?? providerId,
        provider === providerId,
      ),
    ),
  ];
  const projectOptions = projects.map(({ id, title }) => ({ id: `project:${id}`, title }));
  const onSelect = (id: string) => {
    const value = id.slice(id.indexOf(":") + 1);
    if (id.startsWith("project:")) {
      const project = projects.find((entry) => entry.id === value);
      if (project) newSkill(project.id);
      return;
    }
    if (id.startsWith("origin:")) setOrigin(value as SkillOriginFilter);
    if (id.startsWith("invoke:")) setInvoke(value as SkillInvokeFilter);
    if (id.startsWith("provider:")) setProvider(value as SkillProviderFilter);
    if (id === "reset") {
      setOrigin(DEFAULT_SKILL_LIST_FILTER.origin);
      setInvoke(DEFAULT_SKILL_LIST_FILTER.invoke);
      setProvider(DEFAULT_SKILL_LIST_FILTER.provider);
    }
  };
  const customized = origin !== "all" || invoke !== "all" || provider !== "all";
  const filters: PullRequestFilterMenu = {
    actions: [
      { id: "origin", title: gt`Origin`, subactions: originOptions },
      { id: "invoke", title: gt`Invocation`, subactions: invokeOptions },
      { id: "provider", title: gt`Provider`, subactions: providerOptions },
      { id: "reset", title: gt`Reset filters`, attributes: { disabled: !customized } },
      ...(projects.length > 1
        ? [{ id: "project", title: gt`New skill in…`, subactions: projectOptions }]
        : []),
    ],
    customized,
    onSelect,
  };

  const content = (
    <View className={props.sidebar ? "flex-1 bg-drawer" : "flex-1 bg-screen"}>
      <LegendList
        ref={listRef}
        data={items}
        extraData={props.selectedSkillKey}
        keyExtractor={(item) => item.id}
        estimatedItemSize={118}
        recycleItems
        renderScrollComponent={NativeScrollView}
        refreshControl={
          <RefreshControl refreshing={catalog.isRefreshing} onRefresh={catalog.refresh} />
        }
        alwaysBounceVertical
        contentInsetAdjustmentBehavior="never"
        contentInset={{ top }}
        initialScrollOffset={initialOffset > 0 ? initialOffset - top : undefined}
        contentContainerStyle={{ paddingBottom: Math.max(bottom, workspace.bottomClearance) }}
        onScroll={(event) =>
          workspace.recordScrollOffset(
            "skills",
            Math.max(0, event.nativeEvent.contentOffset.y + top),
          )
        }
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <SkillListRow
            item={item}
            sidebar={props.sidebar === true}
            selected={
              activeEnvironmentId !== null &&
              isSelectedSkillRow(props.selectedSkillKey, activeEnvironmentId, item.id)
            }
            onSelect={selectSkill}
            providerLabels={item.providers.map((id) => providerLabels.get(id) ?? id).join(", ")}
          />
        )}
        ListHeaderComponentStyle={{ zIndex: 1 }}
        ListHeaderComponent={
          active ? (
            <>
              <ScrollView
                horizontal
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{
                  paddingHorizontal: 16,
                  paddingTop: 10,
                  paddingBottom: 8,
                  gap: 8,
                }}
              >
                {!props.renderFrame ? (
                  <Chip
                    label={createAction.accessibilityLabel}
                    icon="plus"
                    onPress={createAction.onPress}
                    disabled={createAction.disabled}
                  />
                ) : null}
                {connected.length > 1 ? (
                  <ListFilterMenu
                    label={active.environmentLabel}
                    accessibilityLabel={gt`Environment`}
                    actions={connected.map((env) =>
                      choice(env.environmentId, env.environmentLabel, env === active),
                    )}
                    onSelect={(id) => {
                      const env = connected.find((candidate) => candidate.environmentId === id);
                      if (!env || env === active) return;
                      setEnvironment(env.environmentId);
                      setProvider("all");
                      if (
                        props.selectedSkillKey &&
                        !props.selectedSkillKey.startsWith(
                          skillParamsKey({ environmentId: env.environmentId, skillId: "" }),
                        )
                      ) {
                        openWorkspaceTab("skills", { columns: false });
                      }
                      scrollTo(0);
                    }}
                  />
                ) : null}
                {originOptions.map((option) => (
                  <Chip
                    key={option.id}
                    label={option.title}
                    selected={option.state === "on"}
                    onPress={() => onSelect(option.id)}
                  />
                ))}
                <ListFilterMenu
                  label={invocationLabels[invoke]}
                  accessibilityLabel={gt`Invocation`}
                  active={invoke !== "all"}
                  actions={invokeOptions}
                  onSelect={onSelect}
                />
                <ListFilterMenu
                  label={
                    provider === "all"
                      ? gt`All providers`
                      : (providerLabels.get(provider) ?? provider)
                  }
                  accessibilityLabel={gt`Provider`}
                  active={provider !== "all"}
                  actions={providerOptions}
                  onSelect={onSelect}
                />
                {!props.renderFrame && projects.length > 1 ? (
                  <ListFilterMenu
                    label={gt`New skill in…`}
                    accessibilityLabel={gt`New skill in…`}
                    actions={projectOptions}
                    onSelect={onSelect}
                  />
                ) : null}
              </ScrollView>
              <Text
                className="px-4 pb-2 text-xs tabular-nums text-foreground-muted"
                numberOfLines={1}
              >
                {summary.label}
              </Text>
              {catalog.error && items.length > 0 ? (
                <Text className="px-4 pb-2 text-sm text-foreground-muted">{catalog.error}</Text>
              ) : null}
            </>
          ) : null
        }
        ListEmptyComponent={
          !active ? (
            <EmptyState
              variant="plain"
              title={gt`Connect an environment`}
              detail={gt`Connect an environment to browse its skills.`}
            />
          ) : catalog.isLoading ? (
            <View className="py-8">
              <AppActivityIndicator />
            </View>
          ) : (
            <EmptyState
              variant="plain"
              title={
                catalog.items.length
                  ? gt`No matching skills`
                  : catalog.error
                    ? gt`Could not load skills`
                    : gt`No skills yet`
              }
              detail={
                catalog.items.length
                  ? gt`Try a different search or filter.`
                  : (catalog.error ??
                    (projects.length
                      ? gt`Create a skill in one of your projects.`
                      : gt`Add a project to create a skill.`))
              }
              actionLabel={
                catalog.items.length
                  ? customized
                    ? gt`Reset filters`
                    : undefined
                  : catalog.error
                    ? gt`Retry`
                    : createAction.disabled
                      ? undefined
                      : createAction.accessibilityLabel
              }
              onAction={
                catalog.items.length
                  ? customized
                    ? () => onSelect("reset")
                    : undefined
                  : catalog.error
                    ? catalog.refresh
                    : createAction.onPress
              }
            />
          )
        }
      />
    </View>
  );
  return props.renderFrame ? props.renderFrame(filters, content, [createAction]) : content;
}
