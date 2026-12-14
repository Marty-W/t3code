import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  isListedThreadLineage,
  type ProjectId,
  type ProjectTrackedFolder,
} from "@t3tools/contracts";

import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";

export type ProjectCategory = "work" | "personal";
export type ProjectDirectoryFilter = "all" | "active" | "clusters" | ProjectCategory | "archived";

export interface ProjectRolledUpThread {
  readonly thread: EnvironmentThreadShell;
  readonly viaSibling: {
    readonly projectId: ProjectId;
    readonly projectTitle: string;
    readonly workspaceRoot: string;
  } | null;
}

export interface ProjectDirectoryEntry {
  readonly project: EnvironmentProject;
  readonly category: ProjectCategory;
  readonly isPinned: boolean;
  readonly isArchived: boolean;
  readonly isCluster: boolean;
  readonly trackedFolders: ReadonlyArray<ProjectTrackedFolder>;
  readonly motherProject: { readonly id: ProjectId; readonly title: string } | null;
  readonly directOpenThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly rolledUpOpenThreads: ReadonlyArray<ProjectRolledUpThread>;
  readonly latestActivityAtMs: number;
}

export function normalizeProjectPath(path: string): string {
  const normalized = path.replace(/[\\/]+/g, "/");
  return normalized === "/" ? normalized : normalized.replace(/\/$/, "");
}

export function classifyProjectCategory(workspaceRoot: string): ProjectCategory {
  return /(?:^|\/)work(?:\/|$)/i.test(normalizeProjectPath(workspaceRoot)) ? "work" : "personal";
}

export function isUnsettledTopLevelThread(
  thread: Pick<
    EnvironmentThreadShell,
    "archivedAt" | "deletedAt" | "settledAt" | "settledOverride" | "lineage"
  >,
): boolean {
  return (
    thread.archivedAt === null &&
    thread.deletedAt == null &&
    thread.settledAt === null &&
    thread.settledOverride !== "settled" &&
    isListedThreadLineage(thread.lineage)
  );
}

export function resolveMotherProjectsByArchivedSibling(
  projects: ReadonlyArray<EnvironmentProject>,
): ReadonlyMap<string, EnvironmentProject> {
  const mothersByPath = new Map<string, EnvironmentProject>();
  const pathKey = (project: EnvironmentProject, path: string) =>
    `${project.environmentId}:${normalizeProjectPath(path)}`;
  const ordered = projects.filter((project) => !project.isScratch).sort(compareProjects);
  for (const project of ordered) {
    if (project.archivedAt != null) continue;
    for (const folder of project.trackedFolders ?? []) {
      const key = pathKey(project, folder.path);
      if (!mothersByPath.has(key)) mothersByPath.set(key, project);
    }
  }
  const mothersBySibling = new Map<string, EnvironmentProject>();
  for (const project of ordered) {
    if (project.archivedAt == null) continue;
    const mother = mothersByPath.get(pathKey(project, project.workspaceRoot));
    if (mother) mothersBySibling.set(scopedProjectKey(project.environmentId, project.id), mother);
  }
  return mothersBySibling;
}

function compareProjects(a: EnvironmentProject, b: EnvironmentProject) {
  if ((a.archivedAt != null) !== (b.archivedAt != null)) return a.archivedAt != null ? 1 : -1;
  if (a.archivedAt == null) {
    if ((a.pinnedAt != null) !== (b.pinnedAt != null)) return a.pinnedAt != null ? -1 : 1;
    if (a.pinnedAt && b.pinnedAt) {
      const byPin = Date.parse(b.pinnedAt) - Date.parse(a.pinnedAt);
      if (byPin) return byPin;
    }
  }
  return (
    a.title.localeCompare(b.title) ||
    a.environmentId.localeCompare(b.environmentId) ||
    a.id.localeCompare(b.id)
  );
}

function parseTimestamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : -Infinity;
}

function newestThread(a: EnvironmentThreadShell, b: EnvironmentThreadShell) {
  const left = parseTimestamp(a.updatedAt);
  const right = parseTimestamp(b.updatedAt);
  return (left === right ? 0 : right - left) || a.id.localeCompare(b.id);
}

export function buildProjectDirectory(
  projects: ReadonlyArray<EnvironmentProject>,
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<ProjectDirectoryEntry> {
  const visible = projects.filter((project) => !project.isScratch).sort(compareProjects);
  const mothers = new Map<string, EnvironmentProject>();
  const archivedByPath = new Map<string, EnvironmentProject[]>();
  const pathKey = (project: EnvironmentProject, path: string) =>
    `${project.environmentId}:${normalizeProjectPath(path)}`;
  for (const project of visible) {
    if (project.archivedAt != null) {
      const key = pathKey(project, project.workspaceRoot);
      const siblings = archivedByPath.get(key) ?? [];
      siblings.push(project);
      archivedByPath.set(key, siblings);
    } else {
      for (const folder of project.trackedFolders ?? []) {
        const key = pathKey(project, folder.path);
        if (!mothers.has(key)) mothers.set(key, project);
      }
    }
  }

  const open = new Map<string, EnvironmentThreadShell[]>();
  const latest = new Map<string, number>();
  for (const thread of threads) {
    if (thread.deletedAt != null) continue;
    const key = scopedProjectKey(thread.environmentId, thread.projectId);
    const updated = parseTimestamp(thread.updatedAt);
    if (updated > (latest.get(key) ?? -Infinity)) latest.set(key, updated);
    if (!isUnsettledTopLevelThread(thread)) continue;
    const rows = open.get(key) ?? [];
    rows.push(thread);
    open.set(key, rows);
  }

  return visible.map((project) => {
    const key = scopedProjectKey(project.environmentId, project.id);
    const isArchived = project.archivedAt != null;
    const trackedFolders = project.trackedFolders ?? [];
    const mother = isArchived ? mothers.get(pathKey(project, project.workspaceRoot)) : null;
    const directOpenThreads = (open.get(key) ?? []).sort(newestThread);
    const rolledUp = new Map<string, ProjectRolledUpThread>();
    for (const thread of directOpenThreads) {
      rolledUp.set(scopedThreadKey(thread.environmentId, thread.id), { thread, viaSibling: null });
    }
    let latestActivityAtMs = Math.max(
      parseTimestamp(project.updatedAt),
      latest.get(key) ?? -Infinity,
    );
    const siblings = isArchived
      ? []
      : trackedFolders.flatMap(({ path }) => archivedByPath.get(pathKey(project, path)) ?? []);
    for (const sibling of siblings) {
      const siblingKey = scopedProjectKey(sibling.environmentId, sibling.id);
      latestActivityAtMs = Math.max(latestActivityAtMs, latest.get(siblingKey) ?? -Infinity);
      const viaSibling = {
        projectId: sibling.id,
        projectTitle: sibling.title,
        workspaceRoot: sibling.workspaceRoot,
      };
      for (const thread of open.get(siblingKey) ?? []) {
        const id = scopedThreadKey(thread.environmentId, thread.id);
        if (!rolledUp.has(id)) rolledUp.set(id, { thread, viaSibling });
      }
    }
    const rolledUpOpenThreads = [...rolledUp.values()];
    if (siblings.length) rolledUpOpenThreads.sort((a, b) => newestThread(a.thread, b.thread));
    return {
      project,
      category: classifyProjectCategory(project.workspaceRoot),
      isPinned: project.pinnedAt != null,
      isArchived,
      isCluster: trackedFolders.length > 0,
      trackedFolders,
      motherProject: mother ? { id: mother.id, title: mother.title } : null,
      directOpenThreads,
      rolledUpOpenThreads,
      latestActivityAtMs,
    };
  });
}

export function filterProjectDirectory(
  entries: ReadonlyArray<ProjectDirectoryEntry>,
  filter: { readonly query: string; readonly scope: ProjectDirectoryFilter },
): {
  readonly pinned: ReadonlyArray<ProjectDirectoryEntry>;
  readonly active: ReadonlyArray<ProjectDirectoryEntry>;
  readonly archived: ReadonlyArray<ProjectDirectoryEntry>;
} {
  const query = filter.query.trim().toLowerCase();
  const { scope } = filter;
  const pinned: ProjectDirectoryEntry[] = [];
  const active: ProjectDirectoryEntry[] = [];
  const archived: ProjectDirectoryEntry[] = [];
  for (const entry of entries) {
    if (scope === "active" && entry.isArchived) continue;
    if (scope === "archived" && !entry.isArchived) continue;
    if (scope === "clusters" && !entry.isCluster) continue;
    if ((scope === "work" || scope === "personal") && scope !== entry.category) continue;
    if (
      query &&
      !entry.project.title.toLowerCase().includes(query) &&
      !entry.project.workspaceRoot.toLowerCase().includes(query) &&
      !entry.trackedFolders.some(
        ({ name, path }) =>
          name.toLowerCase().includes(query) || path.toLowerCase().includes(query),
      )
    ) {
      continue;
    }
    if (entry.isArchived) archived.push(entry);
    else if (entry.isPinned) pinned.push(entry);
    else active.push(entry);
  }
  return { pinned, active, archived };
}
