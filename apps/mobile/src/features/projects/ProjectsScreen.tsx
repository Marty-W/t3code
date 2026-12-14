import { useAtom, useAtomValue } from "@effect/atom-react";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { EmptyState } from "../../components/ui/EmptyState";
import { useContentBottomInset, useContentTopInset } from "../../components/ui/useBarInset";
import { resetAndroidWorkspace } from "../../lib/android-workspace-navigation";
import { cn } from "../../lib/cn";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useSearchScrollRestoration } from "../layout/workspace/useSearchScrollRestoration";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { filterProjectDirectory, type ProjectDirectoryEntry } from "./projectDirectoryState";
import { ProjectListRow } from "./ProjectListRow";
import { SpecsSegment } from "./SpecsSegment";
import { isSelectedProjectRow, projectParamsKey } from "./projectParams";
import {
  projectDirectoryAtom,
  projectDirectoryFilterAtom,
  projectsArchivedExpandedAtom,
  projectsHubSegmentAtom,
  sortBadgeCountAtom,
} from "./projectsHubStore";

interface ProjectsScreenProps {
  readonly sidebar?: boolean;
  readonly selectedProjectKey?: string | null;
  readonly selectedSpecKey?: string | null;
}

export function ProjectsScreen(props: ProjectsScreenProps) {
  const gt = useGT();
  const navigation = useNavigation();
  const top = useContentTopInset();
  const bottom = Math.max(useContentBottomInset(), useWorkspaceTabControls()!.bottomClearance);
  const [segment, setSegment] = useAtom(projectsHubSegmentAtom);
  const badge = useAtomValue(sortBadgeCountAtom);
  const labels = {
    projects: gt`Projects`,
    specs: gt({ context: "project planning documents" })`Specs`,
    sort: gt({ context: "review projects that need attention" })`Sort`,
  };
  const selectSegment = (next: "projects" | "specs" | "sort") => {
    if (next === segment) return;
    setSegment(next);
    if (
      props.sidebar &&
      ((props.selectedProjectKey && next !== "projects") ||
        (props.selectedSpecKey && next !== "specs"))
    ) {
      resetAndroidWorkspace(navigation);
    }
  };
  return (
    <View
      className={props.sidebar ? "flex-1 bg-drawer" : "flex-1 bg-screen"}
      style={{ paddingTop: top }}
    >
      <View className="mx-3 my-2 flex-row rounded-2xl bg-subtle-strong p-1">
        {(["projects", "specs", "sort"] as const).map((id) => (
          <Pressable
            key={id}
            testID={`projects-segment-${id}`}
            accessibilityRole="tab"
            accessibilityLabel={labels[id]}
            accessibilityState={{ selected: segment === id }}
            accessibilityValue={id === "sort" && badge > 0 ? { text: String(badge) } : undefined}
            className={cn(
              "min-h-10 flex-1 flex-row items-center justify-center gap-1 rounded-xl px-1 active:opacity-60",
              segment === id && "bg-card",
            )}
            onPress={() => selectSegment(id)}
          >
            <Text
              className={cn(
                "shrink text-center text-sm font-t3-semibold",
                segment === id ? "text-foreground" : "text-foreground-muted",
              )}
            >
              {labels[id]}
            </Text>
            {id === "sort" && badge > 0 ? (
              <Text className="rounded-full bg-primary px-1.5 py-0.5 text-xs font-t3-semibold tabular-nums text-primary-foreground">
                {badge}
              </Text>
            ) : null}
          </Pressable>
        ))}
      </View>
      {segment === "projects" ? (
        <ProjectDirectory {...props} bottom={bottom} />
      ) : segment === "specs" ? (
        <SpecsSegment
          sidebar={props.sidebar}
          selectedSpecKey={props.selectedSpecKey}
          bottom={bottom}
        />
      ) : (
        <NativeScrollView contentContainerStyle={{ paddingBottom: bottom }}>
          <EmptyState
            variant="plain"
            title={labels[segment]}
            detail={gt`Projects that need attention will appear here.`}
          />
        </NativeScrollView>
      )}
    </View>
  );
}

type DirectoryRow = "pinned" | "active" | "archived" | ProjectDirectoryEntry;

function ProjectDirectory(props: ProjectsScreenProps & { readonly bottom: number }) {
  const gt = useGT();
  const selectDetail = useSelectWorkspaceDetail();
  const workspace = useWorkspaceTabControls()!;
  const tab = useWorkspaceTabsSelector((state) => state.tabs.projects)!;
  const entries = useAtomValue(projectDirectoryAtom);
  const [scope, setScope] = useAtom(projectDirectoryFilterAtom);
  const [expanded, setExpanded] = useAtom(projectsArchivedExpandedAtom);
  const { pinned, active, archived } = filterProjectDirectory(entries, { scope, query: tab.query });
  const autoExpand = scope === "archived" || tab.query.trim() !== "";
  const showArchived = autoExpand || expanded;
  const rows: DirectoryRow[] = [];
  if (pinned.length) rows.push("pinned", ...pinned);
  if (active.length) rows.push("active", ...active);
  if (archived.length) {
    rows.push("archived");
    if (showArchived) rows.push(...archived);
  }
  const filters = {
    active: gt`Active`,
    all: gt`All`,
    clusters: gt({ context: "projects with sibling repositories" })`Clusters`,
    work: gt`Work`,
    personal: gt`Personal`,
    archived: gt`Archived`,
  };
  const listRef = useRef<LegendListRef>(null);
  const [initialOffset] = useState(() => workspace.getScrollOffset("projects"));
  const scrollTo = (offset: number) => {
    void listRef.current?.scrollToOffset({ offset, animated: false });
  };
  useSearchScrollRestoration(tab.searchMode, () => scrollTo(tab.scrollOffset));

  return (
    <>
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8, gap: 8 }}
        >
          {(["active", "all", "clusters", "work", "personal", "archived"] as const).map((id) => (
            <Chip
              key={id}
              label={filters[id]}
              selected={scope === id}
              onPress={() => {
                setScope(id);
                scrollTo(0);
              }}
            />
          ))}
        </ScrollView>
      </View>
      <LegendList
        ref={listRef}
        data={rows}
        extraData={props.selectedProjectKey}
        keyExtractor={(row) =>
          typeof row === "string"
            ? row
            : projectParamsKey({
                environmentId: row.project.environmentId,
                projectId: row.project.id,
              })
        }
        estimatedItemSize={84}
        renderScrollComponent={NativeScrollView}
        contentInsetAdjustmentBehavior="never"
        initialScrollOffset={initialOffset}
        contentContainerStyle={{ paddingBottom: props.bottom }}
        onScroll={(event) =>
          workspace.recordScrollOffset("projects", Math.max(0, event.nativeEvent.contentOffset.y))
        }
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          if (typeof item === "string") {
            const collapsible = item === "archived" && !autoExpand;
            const label = item === "pinned" ? gt`Pinned` : filters[item];
            return (
              <Pressable
                className="min-h-11 flex-row items-center gap-2 px-4"
                disabled={!collapsible}
                accessibilityRole={collapsible ? "button" : "header"}
                accessibilityState={collapsible ? { expanded: showArchived } : undefined}
                onPress={() => setExpanded(!expanded)}
              >
                <Text className="text-sm font-t3-semibold text-foreground-muted">{label}</Text>
                {item === "archived" ? (
                  <Text className="text-xs tabular-nums text-foreground-muted">
                    {archived.length}
                  </Text>
                ) : null}
                {collapsible ? (
                  <SymbolView
                    name={showArchived ? "chevron.down" : "chevron.right"}
                    size={14}
                    tintColorClassName="accent-icon-muted"
                  />
                ) : null}
              </Pressable>
            );
          }
          const { environmentId, id: projectId } = item.project;
          return (
            <ProjectListRow
              entry={item}
              sidebar={props.sidebar === true}
              selected={isSelectedProjectRow(props.selectedProjectKey, environmentId, projectId)}
              onPress={() => {
                Keyboard.dismiss();
                selectDetail({ name: "Project", params: { environmentId, projectId } });
              }}
            />
          );
        }}
        ListEmptyComponent={
          <EmptyState
            variant="plain"
            title={entries.length ? gt`No matching projects` : gt`No projects yet`}
            detail={
              entries.length
                ? gt`Try a different search or filter.`
                : gt`Add a project to get started.`
            }
          />
        }
      />
    </>
  );
}
