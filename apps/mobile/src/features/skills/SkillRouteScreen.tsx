import type { StaticScreenProps } from "@react-navigation/native";
import { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { useAndroidWorkspaceBack } from "../layout/workspace/useAndroidWorkspaceNavigation";
import { SkillBadges } from "./SkillListRow";
import type { SkillParams } from "./skillParams";
import { useSkillDocument } from "./useSkillDocument";
import { useSkillsCatalog } from "./useSkillsCatalog";

export function SkillRouteScreen({ route }: StaticScreenProps<SkillParams>) {
  const gt = useGT();
  const goBack = useAndroidWorkspaceBack();
  const { environmentId, skillId, initialSummary, initialFile } = route.params;
  const connected = useWorkspaceEnvironments().some(
    (env) => env.environmentId === environmentId && env.connectionState === "connected",
  );
  const target = connected ? EnvironmentId.make(environmentId) : null;
  const summary = initialSummary?.id === skillId ? initialSummary : null;
  const catalog = useSkillsCatalog(summary ? null : target);
  const skill = summary ?? catalog.items.find((item) => item.id === skillId) ?? null;
  const { state, refresh } = useSkillDocument({
    environmentId: target,
    skill,
    initialFilePath: initialFile,
  });
  return (
    <View className="flex-1 bg-screen">
      <AppBar title={skill?.name ?? gt`Skill`} onBackToList={goBack} />
      <ScreenContent surface="screen">
        <NativeScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ padding: 20, gap: 14 }}
        >
          {skill ? (
            <>
              <SkillBadges item={skill} textClassName="text-foreground-muted" showTypedBytes />
              <Text selectable className="font-mono text-xs text-foreground-muted">
                {skill.rawPath}
              </Text>
              {skill.description ? (
                <Text selectable className="text-base text-foreground">
                  {skill.description}
                </Text>
              ) : null}
            </>
          ) : null}
          {!connected ? (
            <EmptyState
              variant="plain"
              title={gt`Environment offline`}
              detail={gt`Reconnect to read this skill.`}
            />
          ) : state.status === "loading" || (state.status === "idle" && catalog.isLoading) ? (
            <AppActivityIndicator />
          ) : state.status === "metadata-only" ? (
            <Text className="text-foreground-muted">{gt`Only metadata is available. This skill is outside your project workspaces.`}</Text>
          ) : state.status === "ready" ? (
            <View className="gap-2 border-t border-border-subtle pt-4">
              <Text selectable className="font-mono text-sm leading-5 text-foreground">
                {state.body}
              </Text>
              {state.truncated ? (
                <Text className="text-foreground-muted">{gt`Preview truncated`}</Text>
              ) : null}
            </View>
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
      </ScreenContent>
    </View>
  );
}
