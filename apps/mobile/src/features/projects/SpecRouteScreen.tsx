import { RegistryContext, useAtomSet } from "@effect/atom-react";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { use } from "react";
import { View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { useBarOverlap, useSheetContentBottomInset } from "../../components/ui/useBarInset";
import { resetAndroidWorkspace } from "../../lib/android-workspace-navigation";
import { scopedProjectKey } from "../../lib/scopedEntities";
import { useProjects } from "../../state/entities";
import { issueEnvironment } from "../../state/issues";
import { useEnvironmentQuery } from "../../state/query";
import { issueTarget } from "../issues/issueParams";
import { useAndroidWorkspaceBack } from "../layout/workspace/useAndroidWorkspaceNavigation";
import { PullRequestDescription } from "../pull-requests/PullRequestDescription";
import { PullRequestMarkdownRepository } from "../pull-requests/PullRequestMarkdown";
import { resolveMotherProjectsByArchivedSibling } from "./projectDirectoryState";
import { projectsHubSegmentAtom } from "./projectsHubStore";
import { parseRelationsChildProgress, type RelationsChildProgress } from "./relationsProgress";
import { classifySpecKind } from "./specCatalogState";
import { SpecBadges } from "./SpecListRow";
import { specParamsKey, type SpecParams } from "./specParams";
import { useSpecActions } from "./useSpecActions";

export function SpecRouteScreen({ route }: StaticScreenProps<SpecParams>) {
  return <SpecDetail key={specParamsKey(route.params)} {...route.params} />;
}

function SpecDetail({ initialSummary, ownerProjectId: _ownerProjectId, ...params }: SpecParams) {
  const gt = useGT();
  const navigation = useNavigation();
  const goBack = useAndroidWorkspaceBack();
  const setSegment = useAtomSet(projectsHubSegmentAtom);
  const top = useBarOverlap();
  const bottom = useSheetContentBottomInset();
  const registry = use(RegistryContext);
  const detailAtom = issueEnvironment.detail(issueTarget(params));
  const detailQuery = useEnvironmentQuery(detailAtom);
  const detail = detailQuery.data;
  const issue = detail ?? initialSummary;
  const actions = useSpecActions(params, detail);
  const { parkSpec, unparkSpec, dropSpec, restoreSpec, isAllScope } = actions;
  const allProjects = useProjects();
  const directProject = isAllScope
    ? null
    : (allProjects.find(
        (project) =>
          project.environmentId === params.environmentId &&
          project.id === params.projectId &&
          !project.isScratch,
      ) ?? null);
  const ownerProject = directProject
    ? (resolveMotherProjectsByArchivedSibling(allProjects).get(
        scopedProjectKey(directProject.environmentId, directProject.id),
      ) ?? directProject)
    : null;
  const progress = detail ? parseRelationsChildProgress(detail.comments) : null;
  const readOnly = isAllScope
    ? gt`This spec comes from the read-only ALL scope. Its tracker project may be archived or unbound. Open Projects to check its binding.`
    : detail && !parkSpec && !unparkSpec && !dropSpec && !restoreSpec
      ? (actions.blocked ?? gt`This spec's state cannot be changed here.`)
      : null;
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={issue?.displayKey ?? params.issueKey}
        subtitle={ownerProject?.title ?? params.scope}
        onBackToList={goBack}
        actions={[
          {
            icon: "arrow.clockwise",
            accessibilityLabel: gt`Refresh`,
            loading: detailQuery.isPending,
            onPress: () => {
              issueEnvironment.oweDetailRefresh(registry, detailAtom);
              detailQuery.refresh();
            },
          },
        ]}
      />
      <ScreenContent surface="screen">
        <ScreenScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior="never"
          contentContainerClassName="gap-6 px-4"
          contentContainerStyle={{ paddingTop: top + 16, paddingBottom: bottom }}
        >
          {issue ? (
            <ListSection>
              <View className="gap-3 p-4">
                <SpecBadges issue={issue} kind={classifySpecKind(issue.labels)} />
                <Text selectable className="text-xl font-t3-semibold text-foreground">
                  {issue.title}
                </Text>
                {readOnly ? (
                  <Text className="text-sm text-foreground-muted">{readOnly}</Text>
                ) : null}
                {ownerProject && actions.canResume ? (
                  <Button
                    fullWidth
                    icon="text.bubble"
                    tone="primary"
                    label={gt`Resume in ${{ project: ownerProject.title }}`}
                    onPress={() =>
                      actions.resumeSpec({
                        spec: { ownerProject, entry: issue },
                        navigationMode: "push",
                      })
                    }
                  />
                ) : null}
                {parkSpec || unparkSpec || dropSpec || restoreSpec ? (
                  <View className="flex-row flex-wrap gap-2">
                    {parkSpec || unparkSpec ? (
                      <Button
                        size="compact"
                        disabled={actions.busy}
                        label={
                          parkSpec ? gt({ context: "pause work on a spec" })`Park` : gt`Unpark`
                        }
                        onPress={parkSpec ?? unparkSpec!}
                      />
                    ) : null}
                    {dropSpec || restoreSpec ? (
                      <Button
                        size="compact"
                        tone={dropSpec ? "danger" : "secondary"}
                        disabled={actions.busy}
                        label={dropSpec ? gt({ context: "cancel a spec" })`Drop` : gt`Restore`}
                        onPress={dropSpec ?? restoreSpec!}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
              {ownerProject ? (
                <ListActionRow
                  icon="folder"
                  label={ownerProject.title}
                  onPress={() =>
                    navigation.dispatch(
                      StackActions.push("Project", {
                        environmentId: ownerProject.environmentId,
                        projectId: ownerProject.id,
                      }),
                    )
                  }
                />
              ) : readOnly ? (
                <ListActionRow
                  icon="folder"
                  label={gt`Open Projects`}
                  onPress={() => {
                    setSegment("projects");
                    resetAndroidWorkspace(navigation);
                  }}
                />
              ) : null}
            </ListSection>
          ) : null}
          {detailQuery.error ? (
            <EmptyState
              variant="plain"
              title={gt`Could not load spec`}
              detail={detailQuery.error}
            />
          ) : !detail ? (
            <AppActivityIndicator />
          ) : null}
          {progress ? <ChildProgress progress={progress} /> : null}
          {detail ? (
            <PullRequestMarkdownRepository
              params={{
                environmentId: params.environmentId,
                projectId: params.projectId,
                repository: params.scope,
                number: 0,
              }}
              changeRequest={{ provider: detail.tracker, url: detail.url }}
            >
              <PullRequestDescription markdown={detail.body} />
            </PullRequestMarkdownRepository>
          ) : null}
        </ScreenScrollView>
      </ScreenContent>
    </View>
  );
}

function ChildProgress({ progress }: { readonly progress: RelationsChildProgress }) {
  const gt = useGT();
  const { done, total, active, children } = progress;
  return (
    <ListSection title={gt`Progress`}>
      <View className="gap-3 p-4">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="text-sm font-t3-semibold tabular-nums text-foreground">{gt`${{ done }}/${{ total }} done`}</Text>
          {active > 0 ? (
            <Text className="text-sm text-foreground-muted">{gt`${{ active }} active`}</Text>
          ) : null}
        </View>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: total, now: done }}
          className="h-1.5 overflow-hidden rounded-full bg-subtle-strong"
        >
          <View
            className="h-full rounded-full bg-primary"
            style={{ width: `${(done / total) * 100}%` }}
          />
        </View>
        {children.map((child) => (
          <View key={child.key} className="gap-1">
            <View className="flex-row flex-wrap items-center gap-2">
              <Text selectable className="text-xs font-t3-semibold text-foreground-muted">
                {child.key}
              </Text>
              {child.status ? (
                <Text className="rounded-md bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground">
                  {child.status}
                </Text>
              ) : null}
            </View>
            {child.title ? (
              <Text selectable className="text-sm text-foreground">
                {child.title}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </ListSection>
  );
}
