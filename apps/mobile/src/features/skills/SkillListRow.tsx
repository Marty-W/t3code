import { formatSkillBytes } from "@t3tools/client-runtime/skills/list-state";
import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import { msg, useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import {
  selectedThreadRowColors,
  THREAD_LIST_V2_SIDEBAR_ROW_CONTAINER_STYLE,
  THREAD_LIST_V2_SIDEBAR_ROW_STYLE,
} from "../threads/thread-list-v2-row-appearance";

export const SKILL_ORIGIN_LABELS = {
  all: msg("All"),
  core: msg({ context: "skill origin" })`Core`,
  "t3-pstack": "t3-pstack",
  openbot: "OpenBot",
  "repo-local": msg("Repo-local"),
  external: msg({ context: "skill origin" })`External`,
} as const;

export function SkillBadges({
  item,
  textClassName,
  showTypedBytes,
}: {
  readonly item: SkillCatalogItem;
  readonly textClassName: string;
  readonly showTypedBytes?: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const origin =
    item.origin === "openbot-managed" || item.origin === "openbot-local" ? "openbot" : item.origin;
  const badge = cn("rounded-md border border-border-subtle px-1.5 py-0.5 text-xs", textClassName);
  return (
    <View className="flex-row flex-wrap items-center gap-1.5">
      <Text className={badge}>{messages(SKILL_ORIGIN_LABELS[origin])}</Text>
      <Text className={badge}>
        {item.invoke === "auto"
          ? gt`auto · ${{ bytes: formatSkillBytes(item.descBytes) }}`
          : gt({ context: "skill invocation" })`typed`}
      </Text>
      {showTypedBytes && item.invoke === "typed" ? (
        <Text className={badge}>{formatSkillBytes(item.descBytes)}</Text>
      ) : null}
    </View>
  );
}

export function SkillListRow(props: {
  readonly item: SkillCatalogItem;
  readonly providerLabels: string;
  readonly onSelect: (item: SkillCatalogItem) => void;
  readonly selected: boolean;
  readonly sidebar: boolean;
}) {
  const gt = useGT();
  const { item, sidebar, selected } = props;
  const foreground = selected
    ? selectedThreadRowColors.foregroundClassName
    : sidebar
      ? "text-drawer-foreground"
      : "text-foreground";
  const muted = selected
    ? selectedThreadRowColors.mutedForegroundClassName
    : sidebar
      ? "text-drawer-foreground-muted"
      : "text-foreground-muted";
  return (
    <View style={sidebar ? THREAD_LIST_V2_SIDEBAR_ROW_CONTAINER_STYLE : undefined}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => props.onSelect(item)}
        style={sidebar ? THREAD_LIST_V2_SIDEBAR_ROW_STYLE : undefined}
        className={cn(
          "gap-1.5 overflow-hidden",
          sidebar
            ? "bg-drawer active:bg-thread-hover"
            : "border-b border-border-subtle px-4 py-3 active:bg-row-hover",
          selected && "bg-thread-selected",
        )}
      >
        <View className="flex-row items-baseline gap-2">
          <Text
            className={cn("min-w-0 flex-1 text-base font-t3-medium", foreground)}
            numberOfLines={1}
          >
            {item.name}
          </Text>
          {props.providerLabels ? (
            <Text className={cn("max-w-[42%] text-xs", muted)} numberOfLines={1}>
              {props.providerLabels}
            </Text>
          ) : null}
        </View>
        <SkillBadges item={item} textClassName={muted} />
        <Text className={cn("text-sm leading-5", muted)} numberOfLines={2}>
          {item.description || gt`No description`}
        </Text>
      </Pressable>
    </View>
  );
}
