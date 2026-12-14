import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { LegendList } from "@legendapp/list/react-native";
import { StackActions, useNavigation } from "@react-navigation/native";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { part, plural, useGT } from "gt-react-native";
import { Keyboard, Platform, Pressable, View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { RefreshControl } from "../../components/ui/RefreshControl";
import { cn } from "../../lib/cn";
import { scopedProjectKey } from "../../lib/scopedEntities";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { mobilePreferencesAtom } from "../../state/preferences";
import { useEnvironmentScope } from "../../state/session";
import {
  issueInvolvementAtom,
  issueListFiltersAtom,
  issueListStateAtom,
  issueProjectFilterAtom,
} from "../issues/issueListFilters";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { selectedThreadRowColors } from "../threads/thread-list-v2-row-appearance";
import { isSelectedProjectRow } from "./projectParams";
import { sortCollapsedBucketsAtom } from "./projectsHubStore";
import {
  filterSortHygiene,
  toggleSortBucket,
  triageProjectFilter,
  type SortBucketId,
  type SortCollapsedBuckets,
  type SortHygieneState,
  type SortMismatchItem,
  type SortQuietProjectItem,
  type SortTriageBacklogItem,
} from "./sortHygieneState";
import { normalizedIssueKey, type SpecEntry } from "./specCatalogState";
import { SpecListRow } from "./SpecListRow";
import { isSelectedSpecRow, specParams } from "./specParams";
import { useProjectOrganization } from "./useProjectActions";
import { useProjectBriefAndIterate } from "./useProjectBriefAndIterate";
import { useProjectsIssuesSweep } from "./useProjectsIssuesSweep";
import { useSortSpecActions } from "./useSpecActions";

type SortRow =
  | { kind: "header"; id: SortBucketId }
  | { kind: "project"; item: SortMismatchItem | SortQuietProjectItem }
  | { kind: "spec"; spec: SpecEntry; stale: boolean }
  | { kind: "triage"; item: SortTriageBacklogItem };

function sortRows(state: SortHygieneState, collapsed: SortCollapsedBuckets) {
  const rows: SortRow[] = [{ kind: "header", id: "mismatches" }];
  if (!collapsed.mismatches) {
    for (const item of state.mismatches) {
      rows.push({ kind: "project", item });
      for (const spec of item.openSpecs) rows.push({ kind: "spec", spec, stale: false });
    }
  }
  rows.push({ kind: "header", id: "staleSpecs" });
  if (!collapsed.staleSpecs) {
    for (const spec of state.staleSpecs) rows.push({ kind: "spec", spec, stale: true });
  }
  rows.push({ kind: "header", id: "triageBacklogs" });
  if (!collapsed.triageBacklogs) {
    for (const item of state.triageBacklogs) rows.push({ kind: "triage", item });
  }
  rows.push({ kind: "header", id: "quietProjects" });
  if (!collapsed.quietProjects) {
    for (const item of state.quietProjects) rows.push({ kind: "project", item });
  }
  return rows;
}

function sortRowKey(row: SortRow) {
  switch (row.kind) {
    case "header":
      return row.id;
    case "project":
      return scopedProjectKey(row.item.project.environmentId, row.item.project.id);
    case "spec":
      return `${row.stale ? "stale" : "mismatch"}:${row.spec.normalizedKey}`;
    case "triage":
      return `triage:${scopedProjectKey(row.item.environmentId, row.item.projectId)}`;
  }
}

export function SortSegment(props: {
  readonly sidebar?: boolean;
  readonly selectedProjectKey?: string | null;
  readonly selectedSpecKey?: string | null;
  readonly bottom: number;
  readonly state: SortHygieneState;
}) {
  const gt = useGT();
  const query = useWorkspaceTabsSelector((state) => state.tabs.projects.query) ?? "";
  const [collapsed, setCollapsed] = useAtom(sortCollapsedBucketsAtom);
  const { loading, refreshing, refresh, error, truncated } = useProjectsIssuesSweep();
  const filtered = filterSortHygiene(props.state, query);
  const rows = props.state.totalCount ? sortRows(filtered, collapsed) : [];
  const labels = {
    mismatches: gt`Mismatches`,
    staleSpecs: gt`Stale specs`,
    triageBacklogs: gt`Triage backlogs`,
    quietProjects: gt`Quiet active projects`,
  };
  return (
    <LegendList
      data={rows}
      keyExtractor={sortRowKey}
      extraData={[props.selectedProjectKey, props.selectedSpecKey, collapsed, filtered]}
      estimatedItemSize={132}
      renderScrollComponent={Platform.OS === "ios" ? NativeScrollView : undefined}
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{ paddingBottom: props.bottom }}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      alwaysBounceVertical
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      ListHeaderComponent={
        loading ? (
          <AppActivityIndicator />
        ) : error || truncated ? (
          <Text className="mx-3 mb-2 rounded-xl bg-subtle p-3 text-sm text-foreground-muted">
            {error
              ? gt`Some issues could not be loaded. ${{ error }}`
              : gt`Only part of the list could be loaded.`}
          </Text>
        ) : null
      }
      ListEmptyComponent={
        loading || error || truncated || refreshing ? null : (
          <EmptyState
            variant="plain"
            title={gt`All clear`}
            detail={gt`No projects or specs need attention.`}
          />
        )
      }
      renderItem={({ item: row }) => {
        switch (row.kind) {
          case "header": {
            const { id } = row;
            const count = filtered[id].length;
            const expanded = !collapsed[id];
            return (
              <View>
                <Pressable
                  testID={`sort-bucket-${id}`}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  onPress={() => setCollapsed((current) => toggleSortBucket(current, id))}
                  className="min-h-12 flex-row items-center gap-2 bg-subtle px-4 py-2 active:opacity-70"
                >
                  <SymbolView
                    name={expanded ? "chevron.down" : "chevron.right"}
                    size={14}
                    tintColorClassName="accent-icon-muted"
                  />
                  <Text className="flex-1 text-sm font-t3-semibold text-foreground">
                    {labels[id]}
                  </Text>
                  <Text className="rounded-full bg-secondary px-2 py-0.5 text-xs font-t3-semibold tabular-nums text-secondary-foreground">
                    {count}
                  </Text>
                </Pressable>
                {expanded && count === 0 && !loading ? (
                  <Text className="px-4 py-3 text-sm text-foreground-muted">
                    {query.trim() ? gt`No matches` : gt`No items`}
                  </Text>
                ) : null}
              </View>
            );
          }
          case "spec":
            return (
              <SortSpecRow
                spec={row.spec}
                stale={row.stale}
                sidebar={props.sidebar === true}
                selected={isSelectedSpecRow(props.selectedSpecKey, row.spec.entry)}
              />
            );
          case "project": {
            const { project } = row.item;
            return (
              <SortProjectRow
                item={row.item}
                sidebar={props.sidebar === true}
                selected={isSelectedProjectRow(
                  props.selectedProjectKey,
                  project.environmentId,
                  project.id,
                )}
                complete={!loading && !error && !truncated}
              />
            );
          }
          case "triage":
            return <TriageRow item={row.item} />;
        }
      }}
    />
  );
}

function SortSpecRow({
  spec,
  stale,
  sidebar,
  selected,
}: {
  readonly spec: SpecEntry;
  readonly stale: boolean;
  readonly sidebar: boolean;
  readonly selected: boolean;
}) {
  const gt = useGT();
  const selectDetail = useSelectWorkspaceDetail();
  const actions = useSortSpecActions(spec);
  const resume = stale && spec.ownerProject !== null && Boolean(actions?.canResume);
  return (
    <View className={cn("border-b border-border-subtle", !stale && "ml-4 border-l")}>
      <SpecListRow
        spec={spec}
        selected={selected}
        sidebar={sidebar}
        onPress={() => {
          Keyboard.dismiss();
          selectDetail({ name: "Spec", params: specParams(spec) });
        }}
      />
      {actions && (resume || actions.parkSpec || (stale && actions.dropSpec)) ? (
        <View className="flex-row flex-wrap gap-2 px-4 pb-3 pt-1">
          {resume ? (
            <Button
              size="compact"
              label={gt({ context: "continue work on a spec" })`Resume`}
              disabled={actions.busy}
              onPress={() => actions.resumeSpec({ spec, navigationMode: "select" })}
            />
          ) : null}
          {actions.parkSpec ? (
            <Button
              size="compact"
              label={gt({ context: "pause work on a spec" })`Park`}
              disabled={actions.busy}
              onPress={actions.parkSpec}
            />
          ) : null}
          {stale && actions.dropSpec ? (
            <Button
              size="compact"
              tone="danger"
              label={gt({ context: "cancel a spec" })`Drop`}
              disabled={actions.busy}
              onPress={actions.dropSpec}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function SortProjectRow({
  item,
  selected,
  sidebar,
  complete,
}: {
  readonly item: SortMismatchItem | SortQuietProjectItem;
  readonly selected: boolean;
  readonly sidebar: boolean;
  readonly complete: boolean;
}) {
  const gt = useGT();
  const { project } = item;
  const organization = useProjectOrganization(project);
  const selectDetail = useSelectWorkspaceDetail();
  const open = () => {
    Keyboard.dismiss();
    selectDetail({
      name: "Project",
      params: { environmentId: project.environmentId, projectId: project.id },
    });
  };
  const muted = selected
    ? selectedThreadRowColors.mutedForegroundClassName
    : sidebar
      ? "text-drawer-foreground-muted"
      : "text-foreground-muted";
  const mismatch = "openSpecs" in item;
  const specs = mismatch ? item.openSpecs.length : 0;
  const count = mismatch ? item.unsettledThreads.length : 0;
  const summary = mismatch
    ? [
        specs
          ? gt`${plural({ specs }, { one: part`${{ specs }} open spec`, other: part`${{ specs }} open specs` })}`
          : null,
        count
          ? gt`${plural({ count }, { one: part`${{ count }} open thread`, other: part`${{ count }} open threads` })}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : gt`${{ days: item.inactiveDays }}d quiet`;
  return (
    <View className="border-b border-border-subtle pb-3">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={open}
        className={cn(
          "gap-1 px-4 py-3 active:opacity-70",
          sidebar && "mx-1 rounded-xl",
          selected && "bg-thread-selected",
        )}
      >
        <Text
          numberOfLines={1}
          className={cn(
            "text-base font-t3-semibold",
            selected
              ? selectedThreadRowColors.foregroundClassName
              : sidebar
                ? "text-drawer-foreground"
                : "text-foreground",
          )}
        >
          {project.title}
        </Text>
        <Text numberOfLines={1} ellipsizeMode="head" className={cn("text-xs", muted)}>
          {project.workspaceRoot}
        </Text>
        <Text className={cn("text-sm", muted)}>{summary}</Text>
      </Pressable>
      <View className="flex-row flex-wrap gap-2 px-4 pt-1">
        {organization ? (
          <Button
            size="compact"
            label={mismatch ? gt`Unarchive` : gt`Archive`}
            loading={organization.isOrganizing}
            onPress={() => void organization.organize({ archived: !mismatch })}
          />
        ) : null}
        {mismatch ? (
          <Button size="compact" label={gt`Open project`} onPress={open} />
        ) : (
          <BriefButton project={project} openSpecCount={complete ? item.openSpecCount : null} />
        )}
      </View>
    </View>
  );
}

function TriageRow({ item }: { readonly item: SortTriageBacklogItem }) {
  const gt = useGT();
  const navigation = useNavigation();
  const selectTab = useSelectWorkspaceTab();
  const workspace = useWorkspaceTabControls()!;
  const setProject = useAtomSet(issueProjectFilterAtom);
  const setFilters = useAtomSet(issueListFiltersAtom);
  const setState = useAtomSet(issueListStateAtom);
  const setInvolvement = useAtomSet(issueInvolvementAtom);
  const hidden = useAtomValue(
    mobilePreferencesAtom,
    (prefs) => AsyncResult.isSuccess(prefs) && prefs.value.hiddenNavigationTabs?.includes("issues"),
  );
  const first = item.issues[0];
  const open = () => {
    if (hidden && first) {
      Keyboard.dismiss();
      navigation.dispatch(
        StackActions.push("Issue", {
          environmentId: first.environmentId,
          projectId: first.projectId,
          tracker: first.tracker,
          host: first.host,
          scope: first.scope,
          issueKey: first.key,
          initialSummary: first,
        }),
      );
      return;
    }
    Atom.batch(() => {
      setProject(triageProjectFilter(item));
      setFilters({ labels: [], assignee: null });
      setState("open");
      setInvolvement("all");
      workspace.recordScrollOffset("issues", 0);
      workspace.dispatch({ type: "cancel", tab: "issues", scrollToTop: true });
    });
    selectTab("issues");
  };
  return (
    <View className="border-b border-border-subtle px-4 pb-3">
      <Pressable accessibilityRole="button" onPress={open} className="gap-1 py-3 active:opacity-70">
        <View className="flex-row items-center gap-2">
          <Text numberOfLines={1} className="flex-1 text-base font-t3-semibold text-foreground">
            {item.projectTitle}
          </Text>
          <Text className="rounded-full bg-secondary px-2 py-0.5 text-xs font-t3-semibold tabular-nums text-secondary-foreground">
            {gt`${{ count: item.count }} triage`}
          </Text>
        </View>
        {item.issues.slice(0, 3).map((issue) => (
          <Text
            key={normalizedIssueKey(issue)}
            numberOfLines={1}
            className="text-sm text-foreground-muted"
          >
            {issue.displayKey} · {issue.title}
          </Text>
        ))}
      </Pressable>
      <View className="flex-row flex-wrap gap-2">
        <Button
          size="compact"
          label={hidden && first ? gt`Open ${{ key: first.displayKey }}` : gt`Open in Issues`}
          onPress={open}
        />
        {item.project ? <BriefButton project={item.project} triageCount={item.count} /> : null}
      </View>
    </View>
  );
}

function BriefButton({
  project,
  ...counts
}: {
  readonly project: EnvironmentProject;
  readonly triageCount?: number;
  readonly openSpecCount?: number | null;
}) {
  const gt = useGT();
  const canOperate = useEnvironmentScope(project.environmentId, AuthOrchestrationOperateScope);
  const { briefAndIterate, submitting } = useProjectBriefAndIterate(project, {
    navigationMode: "select",
  });
  return canOperate ? (
    <Button
      size="compact"
      label={gt`Brief and iterate`}
      loading={submitting}
      onPress={() => void briefAndIterate(counts)}
    />
  ) : null;
}
