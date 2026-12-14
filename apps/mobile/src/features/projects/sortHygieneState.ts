import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";

import type { ProjectDirectoryEntry } from "./projectDirectoryState";
import {
  filterSpecEntries,
  isActiveSpec,
  normalizedIssueKey,
  type SpecEntry,
} from "./specCatalogState";
import { scopedProjectKey } from "../../lib/scopedEntities";

export const STALE_SPEC_THRESHOLD_DAYS = 21;
export const QUIET_PROJECT_THRESHOLD_DAYS = 30;
export const DAY_MS = 86_400_000;

export interface SortMismatchItem {
  readonly project: EnvironmentProject;
  readonly openSpecs: ReadonlyArray<SpecEntry>;
  readonly unsettledThreads: ReadonlyArray<EnvironmentThreadShell>;
}

export interface SortTriageBacklogItem {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly project: EnvironmentProject | null;
  readonly count: number;
  readonly issues: ReadonlyArray<EnvironmentIssueEntry>;
}

export interface SortQuietProjectItem {
  readonly project: EnvironmentProject;
  readonly openSpecCount: number;
  readonly lastActivityAtMs: number;
  readonly inactiveDays: number;
}

export interface SortHygieneState {
  readonly mismatches: ReadonlyArray<SortMismatchItem>;
  readonly staleSpecs: ReadonlyArray<SpecEntry>;
  readonly triageBacklogs: ReadonlyArray<SortTriageBacklogItem>;
  readonly quietProjects: ReadonlyArray<SortQuietProjectItem>;
  readonly totalCount: number;
}

export type SortBucketId = Exclude<keyof SortHygieneState, "totalCount">;
export type SortCollapsedBuckets = Readonly<Record<SortBucketId, boolean>>;

export function toggleSortBucket(collapsed: SortCollapsedBuckets, id: SortBucketId) {
  return { ...collapsed, [id]: !collapsed[id] };
}

export function triageProjectFilter(item: SortTriageBacklogItem) {
  if (item.project === null || item.project.isScratch) return null;
  const projectIds = new Set(item.issues.map((issue) => issue.projectId));
  if (projectIds.size > 1) return null;
  const [singleProjectId] = projectIds;
  return {
    environmentId: item.environmentId,
    projectId: singleProjectId ?? item.projectId,
  };
}

export function filterSortHygiene(state: SortHygieneState, search: string): SortHygieneState {
  const query = search.trim().toLowerCase();
  if (!query) return state;
  const matches = (value: string) => value.toLowerCase().includes(query);
  const matchesProject = (project: EnvironmentProject) =>
    matches(project.title) ||
    matches(project.workspaceRoot) ||
    project.trackedFolders?.some(({ name, path }) => matches(name) || matches(path));
  const specs = (entries: readonly SpecEntry[]) =>
    filterSpecEntries(entries, { status: "all", projectKey: null, query });
  const triageBacklogs: SortTriageBacklogItem[] = [];
  for (const item of state.triageBacklogs) {
    if (matches(item.projectTitle)) {
      triageBacklogs.push(item);
      continue;
    }
    const matchedIssues = item.issues.filter(
      (issue) => matches(issue.displayKey) || matches(issue.title),
    );
    if (matchedIssues.length > 0) {
      triageBacklogs.push({ ...item, count: matchedIssues.length, issues: matchedIssues });
    }
  }
  return {
    totalCount: state.totalCount,
    mismatches: state.mismatches.filter(
      ({ project, openSpecs, unsettledThreads }) =>
        matchesProject(project) ||
        specs(openSpecs).length > 0 ||
        unsettledThreads.some((thread) => matches(thread.title)),
    ),
    staleSpecs: specs(state.staleSpecs),
    triageBacklogs,
    quietProjects: state.quietProjects.filter(({ project }) => matchesProject(project)),
  };
}

function triageBacklogsFor(
  openIssues: ReadonlyArray<EnvironmentIssueEntry>,
  projects: ReadonlyMap<string, EnvironmentProject>,
  mothersBySibling: ReadonlyMap<string, EnvironmentProject>,
): ReadonlyArray<SortTriageBacklogItem> {
  const unique = new Map<string, EnvironmentIssueEntry>();
  for (const issue of openIssues) {
    if (issue.state.category !== "open" || issue.state.name.toLowerCase() !== "triage") continue;
    const key = normalizedIssueKey(issue);
    const previous = unique.get(key);
    if (
      !previous ||
      (previous.scope.toUpperCase() === "ALL" && issue.scope.toUpperCase() !== "ALL")
    ) {
      unique.set(key, issue);
    }
  }
  const groups = new Map<
    string,
    {
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly projectTitle: string;
      readonly project: EnvironmentProject | null;
      readonly issues: EnvironmentIssueEntry[];
    }
  >();
  for (const issue of unique.values()) {
    const rawKey = scopedProjectKey(issue.environmentId, issue.projectId);
    const resolvedProject =
      issue.scope.toUpperCase() === "ALL"
        ? null
        : (mothersBySibling.get(rawKey) ?? projects.get(rawKey) ?? null);
    const groupKey = resolvedProject
      ? scopedProjectKey(resolvedProject.environmentId, resolvedProject.id)
      : rawKey;
    const existing = groups.get(groupKey);
    if (existing) {
      existing.issues.push(issue);
    } else {
      groups.set(groupKey, {
        environmentId: resolvedProject?.environmentId ?? issue.environmentId,
        projectId: resolvedProject?.id ?? issue.projectId,
        projectTitle: resolvedProject?.title ?? issue.projectTitle,
        project: resolvedProject,
        issues: [issue],
      });
    }
  }
  const items: SortTriageBacklogItem[] = [];
  for (const group of groups.values()) {
    items.push({
      environmentId: group.environmentId,
      projectId: group.projectId,
      projectTitle: group.projectTitle,
      project: group.project,
      count: group.issues.length,
      issues: group.issues,
    });
  }
  return items.sort((a, b) => b.count - a.count || a.projectTitle.localeCompare(b.projectTitle));
}

export function deriveSortHygiene({
  directory,
  specs,
  openIssues,
  nowMs,
}: {
  readonly directory: ReadonlyArray<ProjectDirectoryEntry>;
  readonly specs: ReadonlyArray<SpecEntry>;
  readonly openIssues: ReadonlyArray<EnvironmentIssueEntry>;
  readonly nowMs: number;
}): SortHygieneState {
  const mismatches: SortMismatchItem[] = [];
  const staleSpecs: SpecEntry[] = [];
  const quietProjects: SortQuietProjectItem[] = [];
  const projects = new Map<string, EnvironmentProject>();
  const mothersBySibling = new Map<string, EnvironmentProject>();
  for (const entry of directory) {
    if (entry.project.isScratch) continue;
    projects.set(scopedProjectKey(entry.project.environmentId, entry.project.id), entry.project);
  }
  for (const entry of directory) {
    if (!entry.motherProject) continue;
    const mother = projects.get(
      scopedProjectKey(entry.project.environmentId, entry.motherProject.id),
    );
    if (mother) {
      mothersBySibling.set(scopedProjectKey(entry.project.environmentId, entry.project.id), mother);
    }
  }
  const openByProject = new Map<string, SpecEntry[]>();
  for (const spec of specs) {
    if (!isActiveSpec(spec)) continue;
    const { entry, ownerProject } = spec;
    const name = spec.statusName.toLowerCase();
    if (
      (name === "in progress" || name === "todo") &&
      nowMs - Date.parse(entry.updatedAt) > STALE_SPEC_THRESHOLD_DAYS * DAY_MS
    ) {
      staleSpecs.push(spec);
    }
    if (spec.isAllScope && !ownerProject) continue;
    const key = scopedProjectKey(
      ownerProject?.environmentId ?? entry.environmentId,
      ownerProject?.id ?? entry.projectId,
    );
    const open = openByProject.get(key) ?? [];
    open.push(spec);
    openByProject.set(key, open);
  }

  for (const {
    project,
    isArchived,
    directOpenThreads,
    rolledUpOpenThreads,
    latestActivityAtMs,
  } of directory) {
    if (project.isScratch) continue;
    const key = scopedProjectKey(project.environmentId, project.id);
    if (isArchived) {
      const openSpecs = openByProject.get(key) ?? [];
      if (openSpecs.length || directOpenThreads.length) {
        mismatches.push({ project, openSpecs, unsettledThreads: directOpenThreads });
      }
    } else if (
      rolledUpOpenThreads.length === 0 &&
      Number.isFinite(latestActivityAtMs) &&
      nowMs - latestActivityAtMs > QUIET_PROJECT_THRESHOLD_DAYS * DAY_MS
    ) {
      quietProjects.push({
        project,
        openSpecCount: openByProject.get(key)?.length ?? 0,
        lastActivityAtMs: latestActivityAtMs,
        inactiveDays: Math.floor((nowMs - latestActivityAtMs) / DAY_MS),
      });
    }
  }
  const triageBacklogs = triageBacklogsFor(openIssues, projects, mothersBySibling);
  return {
    mismatches,
    staleSpecs,
    triageBacklogs,
    quietProjects,
    totalCount:
      mismatches.length + staleSpecs.length + triageBacklogs.length + quietProjects.length,
  };
}
