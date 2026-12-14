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

const MAX_TILES = 4;

function shortWorkspacePath(workspaceRoot: string): string {
  const parts = workspaceRoot.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return workspaceRoot;
  return parts.slice(-2).join("/");
}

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
  const scratchSlots = input.scratch ? 1 : 0;
  const needsMoreTile = input.scopes.length + scratchSlots > MAX_TILES;
  const projectLimit = Math.max(0, MAX_TILES - scratchSlots - (needsMoreTile ? 1 : 0));
  const visible = input.scopes.slice(0, projectLimit);
  const selected = input.scopes.find((scope) => selectedMember(scope) !== undefined);
  if (selected && projectLimit > 0 && !visible.includes(selected)) {
    visible[projectLimit - 1] = selected;
  }

  const draftItems = visible.map((scope) => {
    const project =
      selectedMember(scope) ??
      getProjectScopeSelectionTarget(
        scope,
        input.selectedEnvironmentId,
        input.connectedEnvironmentIds,
      );
    const environmentLabel = input.environmentLabels.get(project.environmentId) ?? null;
    return {
      scope,
      project,
      environmentLabel,
    };
  });

  const labelCounts = new Map<string, number>();
  for (const entry of draftItems) {
    const key = `${entry.scope.title}\0${entry.environmentLabel ?? ""}`;
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
  }

  const items: ProjectLaunchpadItem[] = draftItems.map(({ scope, project, environmentLabel }) => {
    const labelKey = `${scope.title}\0${environmentLabel ?? ""}`;
    const duplicate = (labelCounts.get(labelKey) ?? 0) > 1;
    const shortPath = shortWorkspacePath(project.workspaceRoot);
    const subtitle = duplicate
      ? environmentLabel
        ? `${shortPath} · ${environmentLabel}`
        : shortPath
      : (environmentLabel ?? project.workspaceRoot);
    return {
      kind: "project",
      key: scope.key,
      project,
      title: scope.title,
      environmentLabel,
      subtitle,
      selected: scope === selected,
      faviconFallbacks: groupIconFallbacks(scope.projects, project),
    };
  });
  if (input.scratch) items.push({ kind: "scratch", key: "scratch", ...input.scratch });
  const hiddenCount = input.scopes.length - visible.length;
  if (hiddenCount > 0) items.push({ kind: "more", key: "more", hiddenCount });
  return items;
}
