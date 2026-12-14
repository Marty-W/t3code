import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import type { ProjectLaunchpadItem } from "./new-task-project-launchpad";

export function NewTaskProjectGrid(props: {
  readonly items: ReadonlyArray<ProjectLaunchpadItem>;
  readonly disabled: boolean;
  readonly onSelectProject: (project: EnvironmentProject) => void;
  readonly onScratch: () => void;
  readonly onMore: () => void;
}) {
  const gt = useGT();
  return (
    <View className="w-full max-w-[640px] flex-row flex-wrap px-3" testID="new-task-project-grid">
      {props.items.map((item) => {
        const selected = item.kind !== "more" && item.selected;
        const title =
          item.kind === "project"
            ? item.title
            : item.kind === "scratch"
              ? gt`Scratch`
              : gt`More projects`;
        const subtitle =
          item.kind === "more"
            ? "+" + item.hiddenCount
            : item.kind === "project"
              ? (item.environmentLabel ?? item.subtitle)
              : item.subtitle;
        return (
          <View key={item.key} className="w-1/2 p-1">
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: props.disabled }}
              disabled={props.disabled}
              className={cn(
                "flex-1 flex-row items-center gap-2 rounded-2xl border px-3 py-3.5 active:opacity-65",
                selected ? "border-primary bg-primary/10" : "border-border bg-grouped-card",
              )}
              onPress={() => {
                if (item.kind === "project") props.onSelectProject(item.project);
                else if (item.kind === "scratch") props.onScratch();
                else props.onMore();
              }}
            >
              {item.kind === "project" ? (
                <ProjectFavicon
                  environmentId={item.project.environmentId}
                  faviconPath={item.project.faviconPath}
                  projectIcon={item.project.projectIcon}
                  projectTitle={item.project.title}
                  workspaceRoot={item.project.workspaceRoot}
                  fallbackProjects={item.faviconFallbacks}
                  size={22}
                />
              ) : (
                <SymbolView
                  name={item.kind === "scratch" ? "text.bubble" : "magnifyingglass"}
                  size={20}
                  tintColorClassName="accent-icon-muted"
                />
              )}
              <View className="min-w-0 flex-1 gap-0.5">
                <AppText
                  textRole="footnote"
                  className={cn("font-t3-bold", selected && "text-primary-text")}
                  numberOfLines={1}
                >
                  {title}
                </AppText>
                <AppText
                  textRole="caption"
                  className="text-foreground-muted"
                  numberOfLines={1}
                  ellipsizeMode="middle"
                >
                  {subtitle}
                </AppText>
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
