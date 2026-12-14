import type { IssueSummary } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { RelativeTime } from "../../components/RelativeTime";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { issueStatus } from "../issues/issuePresentation";
import { selectedThreadRowColors } from "../threads/thread-list-v2-row-appearance";
import type { SpecEntry, SpecKind } from "./specCatalogState";

export function SpecBadges({
  issue,
  kind,
}: {
  readonly issue: IssueSummary;
  readonly kind: SpecKind | null;
}) {
  const gt = useGT();
  const labels = {
    map: gt({ context: "project planning document" })`Map`,
    spec: gt({ context: "project planning document" })`Spec`,
    grilling: gt`Grilling`,
    research: gt`Research`,
    prototype: gt`Prototype`,
  };
  const status = issueStatus(issue.state);
  return (
    <View className="flex-row flex-wrap items-center gap-1.5">
      <Text className="rounded-md bg-secondary px-1.5 py-0.5 text-xs font-t3-semibold text-secondary-foreground">
        {issue.displayKey}
      </Text>
      {kind ? (
        <Text className="rounded-md bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground">
          {labels[kind]}
        </Text>
      ) : null}
      <Text
        className={cn(
          "rounded-md bg-grouped-card px-1.5 py-0.5 text-xs font-t3-medium",
          status.text,
        )}
      >
        {status.label}
      </Text>
    </View>
  );
}

export function SpecListRow({
  spec,
  selected,
  sidebar,
  onPress,
}: {
  readonly spec: SpecEntry;
  readonly selected: boolean;
  readonly sidebar: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { entry, kind, ownerProject, isAllScope } = spec;
  const muted = selected
    ? selectedThreadRowColors.mutedForegroundClassName
    : sidebar
      ? "text-drawer-foreground-muted"
      : "text-foreground-muted";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        "gap-1.5 px-4 py-3 active:opacity-70",
        sidebar ? "mx-1 rounded-xl" : "border-b border-border-subtle",
        selected && "bg-thread-selected",
      )}
    >
      <SpecBadges issue={entry} kind={kind} />
      <Text
        numberOfLines={2}
        className={cn(
          "text-base font-t3-semibold",
          selected
            ? selectedThreadRowColors.foregroundClassName
            : sidebar
              ? "text-drawer-foreground"
              : "text-foreground",
        )}
      >
        {entry.title}
      </Text>
      <View className="flex-row items-center gap-2">
        <Text numberOfLines={1} className={cn("min-w-0 flex-1 text-xs", muted)}>
          {ownerProject?.title ?? (isAllScope ? entry.scope : entry.projectTitle)}
        </Text>
        {isAllScope ? (
          <Text
            className={cn("rounded-md border border-border-subtle px-1 text-xs", muted)}
          >{gt`Read-only`}</Text>
        ) : null}
        <Text className={cn("text-xs tabular-nums", muted)}>
          <RelativeTime timestamp={entry.updatedAt} />
        </Text>
      </View>
    </Pressable>
  );
}
