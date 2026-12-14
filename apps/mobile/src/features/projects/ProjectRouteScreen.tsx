import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { useBarOverlap, useSheetContentBottomInset } from "../../components/ui/useBarInset";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { useAndroidWorkspaceBack } from "../layout/workspace/useAndroidWorkspaceNavigation";
import { ProjectRepositoriesSection } from "../settings/ProjectRepositoriesSection";
import type { ProjectDirectoryEntry } from "./projectDirectoryState";
import { projectParamsKey, type ProjectParams } from "./projectParams";
import { projectDirectoryAtom } from "./projectsHubStore";
import { useAddProjectAction, useProjectActions } from "./useProjectActions";
import { useProjectBriefAndIterate } from "./useProjectBriefAndIterate";

export function ProjectRouteScreen({ route }: StaticScreenProps<ProjectParams>) {
  const gt = useGT();
  const goBack = useAndroidWorkspaceBack();
  const { environmentId, projectId } = route.params;
  const entry = useAtomValue(projectDirectoryAtom, (entries) =>
    entries.find(
      ({ project }) => project.environmentId === environmentId && project.id === projectId,
    ),
  );
  const environment = useWorkspaceEnvironments().find((env) => env.environmentId === environmentId);
  if (!entry || !environment) {
    return (
      <View className="flex-1 bg-screen">
        <AppBar title={gt`Projects`} onBackToList={goBack} />
        <ScreenContent surface="screen">
          <View className="flex-1 justify-center">
            <EmptyState
              variant="plain"
              title={gt`Project unavailable`}
              detail={gt`Check the connection or choose another project.`}
            />
          </View>
        </ScreenContent>
      </View>
    );
  }
  return (
    <ProjectDetail
      key={projectParamsKey(route.params)}
      entry={entry}
      environmentLabel={environment.environmentLabel}
      goBack={goBack}
    />
  );
}

function ProjectDetail({
  entry,
  environmentLabel,
  goBack,
}: {
  readonly entry: ProjectDirectoryEntry;
  readonly environmentLabel: string;
  readonly goBack: () => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const { project, motherProject, rolledUpOpenThreads } = entry;
  const top = useBarOverlap();
  const bottom = useSheetContentBottomInset();
  const actions = useProjectActions(project);
  const addProject = useAddProjectAction();
  const { briefAndIterate, submitting } = useProjectBriefAndIterate(project, {
    navigationMode: "push",
  });
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={project.title}
        subtitle={project.workspaceRoot}
        onBackToList={goBack}
        actions={[...actions, addProject]}
      />
      <ScreenContent surface="screen">
        <ScreenScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior="never"
          contentContainerClassName="gap-6 px-4"
          contentContainerStyle={{ paddingTop: top + 16, paddingBottom: bottom }}
        >
          <ListSection>
            <View className="gap-3 p-4">
              <View className="flex-row flex-wrap items-center gap-2">
                <Text className="text-sm font-t3-semibold text-foreground">{environmentLabel}</Text>
                <Text className="rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground">
                  {entry.category === "work" ? gt`Work` : gt`Personal`}
                </Text>
                {entry.isArchived ? (
                  <Text className="text-sm text-foreground-muted">{gt`Archived`}</Text>
                ) : null}
              </View>
              <Text selectable className="text-sm text-foreground-muted">
                {project.workspaceRoot}
              </Text>
              <Button
                fullWidth
                tone="primary"
                icon="text.bubble"
                label={gt`Brief and iterate`}
                loading={submitting}
                onPress={() => void briefAndIterate()}
              />
            </View>
            {motherProject ? (
              <ListActionRow
                icon="folder"
                label={gt`Sibling of ${{ project: motherProject.title }}`}
                onPress={() =>
                  navigation.dispatch(
                    StackActions.push("Project", {
                      environmentId: project.environmentId,
                      projectId: motherProject.id,
                    }),
                  )
                }
              />
            ) : null}
          </ListSection>
          <ProjectRepositoriesSection member={project} title={gt`Sibling repositories`} />
          <ListSection title={gt`Open threads`}>
            {rolledUpOpenThreads.length === 0 ? (
              <Text className="p-4 text-sm text-foreground-muted">{gt`No open threads`}</Text>
            ) : null}
            {rolledUpOpenThreads.map(({ thread, viaSibling }) => (
              <ListActionRow
                key={thread.id}
                icon="text.bubble"
                label={thread.title}
                meta={
                  viaSibling ? (
                    <Text className="self-start rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground">{gt`via ${{ sibling: viaSibling.projectTitle }}`}</Text>
                  ) : undefined
                }
                onPress={() =>
                  navigation.dispatch(
                    StackActions.push("Thread", {
                      environmentId: thread.environmentId,
                      threadId: thread.id,
                    }),
                  )
                }
              />
            ))}
          </ListSection>
        </ScreenScrollView>
      </ScreenContent>
    </View>
  );
}
