import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { IssueListEntry, IssueListInput, IssueListResult } from "@t3tools/contracts";

import { resolveMotherProjectsByArchivedSibling } from "./projectDirectoryState";
import { scopedProjectKey } from "../../lib/scopedEntities";

export const PLANNING_LABELS = [
  "Type/Spec",
  "wayfinder/map",
  "Type/Grilling",
  "Type/Research",
  "Type/Prototype",
] as const;
export type SpecKind = "map" | "spec" | "grilling" | "research" | "prototype";
export type SpecStatusFilter =
  | "active"
  | "in-progress"
  | "todo"
  | "grilling"
  | "parked"
  | "canceled"
  | "all";

export interface SpecEntry {
  readonly entry: EnvironmentIssueEntry;
  readonly kind: SpecKind;
  readonly normalizedKey: string;
  readonly isAllScope: boolean;
  readonly writable: boolean;
  readonly ownerProject: EnvironmentProject | null;
  readonly statusName: string;
}

const kinds = Object.entries({
  "wayfinder/map": "map",
  "Type/Spec": "spec",
  "Type/Grilling": "grilling",
  "Type/Research": "research",
  "Type/Prototype": "prototype",
} satisfies Record<(typeof PLANNING_LABELS)[number], SpecKind>);

export function classifySpecKind(
  labels: ReadonlyArray<{ readonly name: string }>,
): SpecKind | null {
  const names = new Set(labels.map(({ name }) => name.toLowerCase()));
  for (const [label, kind] of kinds) {
    if (names.has(label.toLowerCase())) return kind;
  }
  return null;
}

export function normalizedIssueKey(entry: EnvironmentIssueEntry) {
  const scopePart =
    entry.tracker === "linear"
      ? entry.key.toUpperCase()
      : `${entry.scope.toLowerCase()}:${entry.key.toUpperCase()}`;
  return `${entry.environmentId}:${entry.tracker}:${entry.host.toLowerCase()}:${scopePart}`;
}

function preferSpec(candidate: SpecEntry, current: SpecEntry) {
  if (candidate.writable !== current.writable) return candidate.writable;
  if (candidate.writable) {
    const archived = candidate.ownerProject?.archivedAt != null;
    if (archived !== (current.ownerProject?.archivedAt != null)) return !archived;
  }
  return Date.parse(candidate.entry.updatedAt) > Date.parse(current.entry.updatedAt);
}

export function collectSpecEntries(
  entries: ReadonlyArray<EnvironmentIssueEntry>,
  projects: ReadonlyArray<EnvironmentProject>,
): ReadonlyArray<SpecEntry> {
  const byId = new Map(
    projects.map((project) => [scopedProjectKey(project.environmentId, project.id), project]),
  );
  const mothersBySibling = resolveMotherProjectsByArchivedSibling(projects);

  const specs = new Map<string, SpecEntry>();
  for (const entry of entries) {
    const kind = classifySpecKind(entry.labels);
    if (!kind) continue;
    const normalizedKey = normalizedIssueKey(entry);
    const isAllScope = entry.scope.toUpperCase() === "ALL";
    const entryProjectKey = scopedProjectKey(entry.environmentId, entry.projectId);
    const directProject = isAllScope ? null : (byId.get(entryProjectKey) ?? null);
    const ownerProject =
      directProject && !directProject.isScratch
        ? (mothersBySibling.get(entryProjectKey) ?? directProject)
        : null;
    const spec = {
      entry,
      kind,
      normalizedKey,
      isAllScope,
      writable: !isAllScope,
      ownerProject,
      statusName: entry.state.name,
    };
    const previous = specs.get(normalizedKey);
    if (!previous || preferSpec(spec, previous)) specs.set(normalizedKey, spec);
  }
  return [...specs.values()].sort(
    (a, b) =>
      Date.parse(b.entry.updatedAt) - Date.parse(a.entry.updatedAt) ||
      a.entry.displayKey.localeCompare(b.entry.displayKey),
  );
}

export function specProjectKey(spec: SpecEntry): string {
  if (spec.isAllScope && !spec.ownerProject) {
    return `${spec.entry.environmentId}:scope:${spec.entry.scope.toUpperCase()}`;
  }
  return scopedProjectKey(
    spec.ownerProject?.environmentId ?? spec.entry.environmentId,
    spec.ownerProject?.id ?? spec.entry.projectId,
  );
}

export function isActiveSpec(spec: SpecEntry): boolean {
  return spec.entry.state.category === "open" && spec.statusName.toLowerCase() !== "parked";
}

function matchesStatus(spec: SpecEntry, status: SpecStatusFilter) {
  const name = spec.statusName.toLowerCase();
  const isOpen = spec.entry.state.category === "open";
  switch (status) {
    case "active":
      return isActiveSpec(spec);
    case "in-progress":
      return isOpen && name === "in progress";
    case "todo":
      return isOpen && name === "todo";
    case "grilling":
      return spec.kind === "grilling" && isActiveSpec(spec);
    case "parked":
      return isOpen && name === "parked";
    case "canceled":
      return name === "canceled" || spec.entry.state.closeReason === "canceled";
    case "all":
      return true;
  }
}

export function filterSpecEntries(
  specs: ReadonlyArray<SpecEntry>,
  filter: {
    readonly query: string;
    readonly status: SpecStatusFilter;
    readonly projectKey: string | null;
  },
): ReadonlyArray<SpecEntry> {
  const query = filter.query.trim().toLowerCase();
  return specs.filter((spec) => {
    if (filter.projectKey !== null && specProjectKey(spec) !== filter.projectKey) return false;
    if (!matchesStatus(spec, filter.status)) return false;
    if (!query) return true;
    const { entry } = spec;
    return (
      [
        entry.displayKey,
        entry.key,
        entry.title,
        entry.projectTitle,
        entry.scope,
        spec.ownerProject?.title,
      ].some((value) => value?.toLowerCase().includes(query)) ||
      entry.labels.some(({ name }) => name.toLowerCase().includes(query))
    );
  });
}

export const OPEN_ISSUE_SWEEP_LIMIT = 200;
export const MAX_SWEEP_PAGES = 10;
type LoadPage = (input: IssueListInput) => Promise<IssueListResult>;
export interface IssueSweep {
  readonly entries: ReadonlyArray<IssueListEntry>;
  readonly errors: ReadonlyArray<string>;
  readonly truncated: boolean;
}

async function sweep(loadPage: LoadPage, input: IssueListInput): Promise<IssueSweep> {
  const entries: IssueListEntry[] = [];
  const errors: string[] = [];
  let truncated = false;
  let cursors: IssueListInput["cursors"];
  for (let page = 0; page < MAX_SWEEP_PAGES; page++) {
    let result: IssueListResult;
    try {
      result = await loadPage({
        ...input,
        limit: OPEN_ISSUE_SWEEP_LIMIT,
        ...(cursors && { cursors }),
      });
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      truncated = true;
      break;
    }
    entries.push(...result.entries);
    if (result.errors.length > 0) truncated = true;
    for (const error of result.errors) errors.push(`${error.projectTitle}: ${error.message}`);
    const pending = Object.entries(result.nextCursors);
    const next = pending.filter(([scope, cursor]) => cursors?.[scope] !== cursor);
    if (pending.length !== next.length || (next.length > 0 && page + 1 === MAX_SWEEP_PAGES)) {
      truncated = true;
    }
    if (next.length === 0) break;
    cursors = Object.fromEntries(next);
  }
  return { entries, errors, truncated };
}

/**
 * The live vib-linear-shim requires every requested label. One unfiltered open sweep
 * covers all five planning kinds and Triage. Closed reads use one sweep per label
 * to avoid downloading the history of closed leaf tasks.
 */
export function fetchOpenIssuesSweep(loadPage: LoadPage): Promise<IssueSweep> {
  return sweep(loadPage, { state: "open" });
}

export async function fetchClosedPlanningSpecsSweep(loadPage: LoadPage): Promise<IssueSweep> {
  const results = await Promise.all(
    PLANNING_LABELS.map((label) => sweep(loadPage, { state: "closed", labels: [label] })),
  );
  return {
    entries: results.flatMap((result) => result.entries),
    errors: results.flatMap((result) => result.errors),
    truncated: results.some((result) => result.truncated),
  };
}
