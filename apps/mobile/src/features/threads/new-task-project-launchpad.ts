import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts";

import { scopedProjectKey } from "../../lib/scopedEntities";
import type { HomeProjectScope } from "../home/homeThreadList";
import { getProjectScopeSelectionTarget } from "./new-task-project-selection";

export type ProjectLaunchpadItem =
  | {
      readonly kind: "project";
      readonly key: string;
      readonly project: EnvironmentProject;
      readonly title: string;
      readonly environmentLabel: string | null;
      readonly subtitle: string;
      readonly selected: boolean;
      readonly faviconFallbacks: ReadonlyArray<EnvironmentProject>;
    }
  | {
      readonly kind: "scratch";
      readonly key: "scratch";
      readonly selected: boolean;
      readonly subtitle: string;
    }
  | { readonly kind: "more"; readonly key: "more"; readonly hiddenCount: number };

const PROJECT_LIMIT = 6;

export function buildProjectLaunchpadItems(input: {
  readonly scopes: ReadonlyArray<HomeProjectScope>;
  readonly selectedProjectKey: string | null;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly connectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly environmentLabels: ReadonlyMap<EnvironmentId, string>;
  readonly scratch: { readonly selected: boolean; readonly subtitle: string } | null;
}): ReadonlyArray<ProjectLaunchpadItem> {
  const selectedMember = (scope: HomeProjectScope) =>
    scope.projects.find(
      (project) => scopedProjectKey(project.environmentId, project.id) === input.selectedProjectKey,
    );
  const visible = input.scopes.slice(0, PROJECT_LIMIT);
  const selected = input.scopes.find((scope) => selectedMember(scope) !== undefined);
  if (selected && !visible.includes(selected)) visible[PROJECT_LIMIT - 1] = selected;

  const items: ProjectLaunchpadItem[] = visible.map((scope) => {
    const project =
      selectedMember(scope) ??
      getProjectScopeSelectionTarget(
        scope,
        input.selectedEnvironmentId,
        input.connectedEnvironmentIds,
      );
    const environmentLabel = input.environmentLabels.get(project.environmentId) ?? null;
    return {
      kind: "project",
      key: scope.key,
      project,
      title: scope.title,
      environmentLabel,
      subtitle: project.workspaceRoot,
      selected: scope === selected,
      faviconFallbacks: groupIconFallbacks(scope.projects, project),
    };
  });
  if (input.scratch) items.push({ kind: "scratch", key: "scratch", ...input.scratch });
  const hiddenCount = input.scopes.length - visible.length;
  if (hiddenCount > 0) items.push({ kind: "more", key: "more", hiddenCount });
  return items;
}
