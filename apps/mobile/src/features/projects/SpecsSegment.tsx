import { useAtom } from "@effect/atom-react";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useGT } from "gt-react-native";
import { useRef } from "react";
import { Keyboard, Platform, ScrollView, View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { EmptyState } from "../../components/ui/EmptyState";
import { RefreshControl } from "../../components/ui/RefreshControl";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { useWorkspaceTabsSelector } from "../layout/workspace/WorkspaceTabsContext";
import { specProjectFilterAtom, specStatusFilterAtom } from "./projectsHubStore";
import { filterSpecEntries, specProjectKey } from "./specCatalogState";
import { SpecListRow } from "./SpecListRow";
import { isSelectedSpecRow, specParams } from "./specParams";
import { useProjectsIssuesSweep } from "./useProjectsIssuesSweep";

export function SpecsSegment(props: {
  readonly sidebar?: boolean;
  readonly selectedSpecKey?: string | null;
  readonly bottom: number;
}) {
  const gt = useGT();
  const selectDetail = useSelectWorkspaceDetail();
  const query = useWorkspaceTabsSelector((state) => state.tabs.projects.query) ?? "";
  const [status, setStatus] = useAtom(specStatusFilterAtom);
  const [projectKey, setProjectKey] = useAtom(specProjectFilterAtom);
  const { specs, loading, refreshing, refresh, error, truncated } = useProjectsIssuesSweep({
    includeClosed: status === "canceled" || status === "all",
  });
  const list = useRef<LegendListRef>(null);
  const scrollToTop = () => void list.current?.scrollToOffset({ offset: 0, animated: false });
  const statuses = {
    active: gt`Active`,
    "in-progress": gt`In Progress`,
    todo: gt`Todo`,
    grilling: gt`Grilling`,
    parked: gt`Parked`,
    canceled: gt`Canceled`,
    all: gt`All`,
  };
  const titles = new Map<string, string>();
  for (const spec of specs) {
    titles.set(
      specProjectKey(spec),
      spec.ownerProject?.title ?? (spec.isAllScope ? gt`All (read-only)` : spec.entry.projectTitle),
    );
  }
  const projects = [...titles].sort((a, b) => a[1].localeCompare(b[1]));
  const activeProjectKey = projectKey !== null && titles.has(projectKey) ? projectKey : null;
  const rows = filterSpecEntries(specs, { query, status, projectKey: activeProjectKey });
  return (
    <>
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8, gap: 8 }}
        >
          {(
            ["active", "in-progress", "todo", "grilling", "parked", "canceled", "all"] as const
          ).map((id) => (
            <Chip
              key={id}
              label={statuses[id]}
              selected={status === id}
              onPress={() => {
                setStatus(id);
                scrollToTop();
              }}
            />
          ))}
        </ScrollView>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8, gap: 8 }}
        >
          <Chip
            label={gt`All projects`}
            selected={activeProjectKey === null}
            onPress={() => {
              setProjectKey(null);
              scrollToTop();
            }}
          />
          {projects.map(([key, title]) => (
            <Chip
              key={key}
              label={title}
              selected={activeProjectKey === key}
              onPress={() => {
                setProjectKey(key);
                scrollToTop();
              }}
            />
          ))}
        </ScrollView>
      </View>
      <LegendList
        ref={list}
        data={rows}
        extraData={props.selectedSpecKey}
        keyExtractor={(spec) => spec.normalizedKey}
        estimatedItemSize={106}
        renderScrollComponent={Platform.OS === "ios" ? NativeScrollView : undefined}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingBottom: props.bottom }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        alwaysBounceVertical
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        ListHeaderComponent={
          error || truncated ? (
            <Text className="mx-3 mb-2 rounded-xl bg-subtle p-3 text-sm text-foreground-muted">
              {error
                ? gt`Some specs could not be loaded. ${{ error }}`
                : gt`Only part of the list could be loaded.`}
            </Text>
          ) : null
        }
        renderItem={({ item }) => (
          <SpecListRow
            spec={item}
            sidebar={props.sidebar === true}
            selected={isSelectedSpecRow(props.selectedSpecKey, item.entry)}
            onPress={() => {
              Keyboard.dismiss();
              selectDetail({ name: "Spec", params: specParams(item) });
            }}
          />
        )}
        ListEmptyComponent={
          loading ? (
            <AppActivityIndicator />
          ) : (
            <EmptyState
              variant="plain"
              title={gt`No matching specs`}
              detail={gt`Try a different search or filter, or pull to refresh.`}
            />
          )
        }
      />
    </>
  );
}
