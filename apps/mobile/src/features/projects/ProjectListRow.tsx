import { part, plural, useGT } from "gt-react-native";
import { Pressable, View } from "react-native";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { AppText as Text } from "../../components/ui/AppText";
import { IconButton } from "../../components/ui/IconButton";
import { cn } from "../../lib/cn";
import { selectedThreadRowColors } from "../threads/thread-list-v2-row-appearance";
import type { ProjectDirectoryEntry } from "./projectDirectoryState";
import { useProjectActions } from "./useProjectActions";

export function ProjectListRow(props: {
  readonly entry: ProjectDirectoryEntry;
  readonly selected: boolean;
  readonly sidebar: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { entry, selected, sidebar } = props;
  const { project } = entry;
  const actions = useProjectActions(project);
  const count = entry.rolledUpOpenThreads.length;
  const siblings = entry.trackedFolders.length;
  const muted = selected
    ? selectedThreadRowColors.mutedForegroundClassName
    : sidebar
      ? "text-drawer-foreground-muted"
      : "text-foreground-muted";
  return (
    <View
      className={cn(
        "flex-row items-center pr-2",
        sidebar ? "mx-1 rounded-xl" : "border-b border-border-subtle",
        selected && "bg-thread-selected",
      )}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={props.onPress}
        className="min-w-0 flex-1 flex-row items-center gap-3 py-3 pl-4 pr-1 active:opacity-70"
      >
        <ProjectFavicon
          environmentId={project.environmentId}
          projectTitle={project.title}
          workspaceRoot={project.workspaceRoot}
          faviconPath={project.faviconPath}
          projectIcon={project.projectIcon}
          size={30}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Text
              className={cn(
                "shrink text-base font-t3-semibold",
                selected
                  ? selectedThreadRowColors.foregroundClassName
                  : sidebar
                    ? "text-drawer-foreground"
                    : "text-foreground",
              )}
              numberOfLines={1}
            >
              {project.title}
            </Text>
            {entry.isArchived ? (
              <Text
                className={cn("rounded-md border border-border-subtle px-1 text-xs", muted)}
              >{gt`Archived`}</Text>
            ) : null}
          </View>
          <Text className={cn("text-xs", muted)} numberOfLines={1} ellipsizeMode="head">
            {project.workspaceRoot}
          </Text>
          <Text className={cn("text-xs", muted)} numberOfLines={2}>
            {[
              siblings > 0
                ? gt`${plural({ siblings }, { one: part`${{ siblings }} sibling`, other: part`${{ siblings }} siblings` })}`
                : null,
              gt`${plural({ count }, { one: part`${{ count }} open thread`, other: part`${{ count }} open threads` })}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
      </Pressable>
      {actions.map((action) => (
        <IconButton
          key={action.icon}
          {...action}
          tintColorClassName={
            selected ? selectedThreadRowColors.iconTintClassName : "accent-icon-muted"
          }
        />
      ))}
    </View>
  );
}
