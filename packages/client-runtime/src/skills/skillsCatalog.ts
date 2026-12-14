import type { ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import {
  fileBasename,
  normalizeProjectPathForComparison,
  normalizeProjectPathForDispatch,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { isAgentsProject } from "./skillAuthoring.ts";
import { parseSkillFrontmatter, utf8ByteLength } from "./skillFrontmatter.ts";
import {
  skillOrigins,
  type DiscoveredWorkspaceSkill,
  type SkillCatalogItem,
  type SkillCatalogProject,
  type SkillCatalogProvider,
  type SkillCatalogSummary,
  type SkillDiscoveryTarget,
  type SkillOrigin,
  type SkillProviderState,
  type SkillWorkspaceIo,
  type SkillWorkspaceLocation,
  type SkillWorktreeRoot,
} from "./skillTypes.ts";

interface SkillWorkspaceRoot {
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly kind: "workspace-root" | "worktree" | "tracked-folder";
}

interface ProviderSkillObservation {
  readonly enabled: boolean;
  readonly invoke: SkillCatalogItem["invoke"];
  readonly descBytes: number | null;
  readonly providerName: string;
}

interface CatalogAccumulator {
  readonly key: string;
  winner: Pick<SkillCatalogItem, "name" | "origin" | "workspace" | "rawPath">;
  description: string;
  frontmatterInvoke: SkillCatalogItem["invoke"] | null;
  readonly providerStates: Map<ProviderInstanceId, ProviderSkillObservation>;
}

const ROOT_KIND_PRIORITY: Record<SkillWorkspaceRoot["kind"], number> = {
  "workspace-root": 0,
  worktree: 1,
  "tracked-folder": 2,
};

function activeProject(project: SkillCatalogProject) {
  return !project.archivedAt && !project.isScratch;
}

function isSkillSources(folder: { readonly name: string; readonly path: string }) {
  return (
    folder.name.toLowerCase() === "skill-sources" ||
    fileBasename(folder.path).toLowerCase() === "skill-sources"
  );
}

function joinPath(directory: string, file: string) {
  return directory && !directory.endsWith("/") ? `${directory}/${file}` : directory + file;
}

function skillDirectory(path: string) {
  return normalizeProjectPathForDispatch(path)
    .replaceAll("\\", "/")
    .replace(/\/SKILL\.md$/i, "");
}

function normalizeDescription(value: string | undefined) {
  return value ? value.trim().replace(/\s+/g, " ") : "";
}

export function buildSkillWorkspaceRoots(
  projects: readonly SkillCatalogProject[],
  worktrees: readonly SkillWorktreeRoot[] = [],
) {
  const roots: SkillWorkspaceRoot[] = [];
  const active = projects.filter(activeProject);
  const activeProjectIds = new Set(active.map((project) => project.id));
  for (const project of active) {
    roots.push({
      projectId: project.id,
      cwd: normalizeProjectPathForDispatch(project.workspaceRoot),
      kind: "workspace-root",
    });
    for (const folder of project.trackedFolders ?? []) {
      roots.push({
        projectId: project.id,
        cwd: normalizeProjectPathForDispatch(folder.path),
        kind: "tracked-folder",
      });
    }
  }
  for (const worktree of worktrees) {
    if (!activeProjectIds.has(worktree.projectId)) continue;
    roots.push({
      projectId: worktree.projectId,
      cwd: normalizeProjectPathForDispatch(worktree.cwd),
      kind: "worktree",
    });
  }
  return roots.sort(
    (a, b) =>
      b.cwd.length - a.cwd.length || ROOT_KIND_PRIORITY[a.kind] - ROOT_KIND_PRIORITY[b.kind],
  );
}

function workspaceLocation(
  projectId: ProjectId,
  cwd: string,
  relativeDir: string,
): SkillWorkspaceLocation {
  return { projectId, cwd, relativeDir, skillMdPath: joinPath(relativeDir, "SKILL.md") };
}

export function resolveSkillWorkspace(rawPath: string, roots: readonly SkillWorkspaceRoot[]) {
  const directory = skillDirectory(rawPath);
  for (const { projectId, cwd } of roots) {
    const relative = workspaceRelativeFilePath(directory, cwd);
    if (relative !== null)
      return workspaceLocation(projectId, cwd, relative === "." ? "" : relative);
  }
  return null;
}

const agentsDirectories = [
  { directoryPath: "skills/core", origin: "core" },
  { directoryPath: "skills/openbot", origin: "openbot-managed" },
  { directoryPath: "t3-pstack/plugins/pstack/skills", origin: "t3-pstack" },
] as const;
const repoDirectories = [".agents/skills", ".claude/skills"];

export function buildSkillDiscoveryTargets(projects: readonly SkillCatalogProject[]) {
  const targets = new Map<string, SkillDiscoveryTarget>();
  function add(projectId: ProjectId, path: string, directoryPath: string, origin: SkillOrigin) {
    const cwd = normalizeProjectPathForDispatch(path);
    const key = normalizeProjectPathForComparison(joinPath(cwd, directoryPath));
    if (!targets.has(key)) targets.set(key, { projectId, cwd, directoryPath, origin });
  }
  for (const project of projects.filter(activeProject)) {
    if (isAgentsProject(project)) {
      for (const { directoryPath, origin } of agentsDirectories) {
        add(project.id, project.workspaceRoot, directoryPath, origin);
      }
    }
    for (const folder of project.trackedFolders ?? []) {
      if (isSkillSources(folder)) add(project.id, folder.path, "", "openbot-local");
    }
    for (const directory of repoDirectories) {
      add(project.id, project.workspaceRoot, directory, "repo-local");
    }
  }
  return [...targets.values()];
}

export function classifySkillOrigin(
  rawPath: string,
  workspace: SkillWorkspaceLocation | null,
  projects: readonly SkillCatalogProject[],
): SkillOrigin {
  const directory = skillDirectory(rawPath).toLowerCase();
  const project = workspace && projects.find((candidate) => candidate.id === workspace.projectId);
  const relativeLower = workspace?.relativeDir.toLowerCase() ?? "";
  for (const { directoryPath, origin } of agentsDirectories) {
    if (
      directory.includes(`/agents/${directoryPath}/`) ||
      (origin === "t3-pstack" && directory.includes(`/${directoryPath}/`)) ||
      (project && isAgentsProject(project) && relativeLower.startsWith(`${directoryPath}/`))
    )
      return origin;
  }
  if (
    /\/openbot\/agents\/.*\/(?:skill-sources|\.agents\/skills)\//.test(directory) ||
    (workspace &&
      project?.trackedFolders?.some(
        (folder) =>
          isSkillSources(folder) &&
          normalizeProjectPathForComparison(folder.path) ===
            normalizeProjectPathForComparison(workspace.cwd),
      ))
  ) {
    return "openbot-local";
  }
  if (
    !workspace &&
    /^(?:~|(?:[a-z]:)?\/(?:users|home)\/[^/]+|\/root)\/\.(?:claude|agents)\/skills\//.test(
      directory,
    )
  ) {
    return "external";
  }
  return repoDirectories.some((path) => directory.includes(`/${path}/`))
    ? "repo-local"
    : "external";
}

function normalizedName(name: string) {
  return name.trim().toLowerCase();
}

export function canonicalSkillName(name: string, origin: SkillOrigin) {
  const trimmed = name.trim();
  return origin === "t3-pstack" ? trimmed.replace(/^(?:t3-)?pstack:/i, "") : trimmed;
}

function workspaceFileKey(workspace: SkillWorkspaceLocation | null) {
  if (!workspace) return null;
  return `${workspace.projectId}:${normalizeProjectPathForComparison(workspace.cwd)}:${normalizeProjectPathForComparison(workspace.skillMdPath)}`;
}

function skillKey(
  name: string,
  origin: SkillOrigin,
  workspace: SkillWorkspaceLocation | null,
  rawPath: string,
) {
  const canonical = normalizedName(canonicalSkillName(name, origin));
  if (origin !== "repo-local") return canonical;
  return workspace
    ? `repo-local:${workspace.projectId}:${canonical}`
    : `repo-local:${normalizeProjectPathForComparison(skillDirectory(rawPath))}`;
}

function recordProviderState(
  states: Map<ProviderInstanceId, ProviderSkillObservation>,
  providerId: ProviderInstanceId,
  next: ProviderSkillObservation,
) {
  const previous = states.get(providerId);
  if (!previous) {
    states.set(providerId, next);
    return;
  }
  states.set(providerId, {
    enabled: previous.enabled || next.enabled,
    invoke: previous.invoke === "typed" || next.invoke === "typed" ? "typed" : "auto",
    descBytes: next.descBytes ?? previous.descBytes,
    providerName: previous.enabled
      ? previous.providerName
      : next.enabled
        ? next.providerName
        : previous.providerName,
  });
}

function resolveMergedInvoke(entry: CatalogAccumulator): SkillCatalogItem["invoke"] {
  if (entry.frontmatterInvoke === "typed") return "typed";
  if (entry.providerStates.size === 0) return entry.frontmatterInvoke ?? "auto";
  const states = [...entry.providerStates.values()];
  const enabledStates = states.filter((state) => state.enabled);
  const relevant = enabledStates.length > 0 ? enabledStates : states;
  return relevant.every((state) => state.invoke === "typed") ? "typed" : "auto";
}

export function buildSkillsCatalog(input: {
  readonly providers: readonly SkillCatalogProvider[];
  readonly projects: readonly SkillCatalogProject[];
  readonly discovered?: readonly DiscoveredWorkspaceSkill[];
  readonly worktrees?: readonly SkillWorktreeRoot[];
}) {
  const roots = buildSkillWorkspaceRoots(input.projects, input.worktrees);
  const providers = input.providers.filter((provider) => provider.enabled !== false);
  const catalog = new Map<string, CatalogAccumulator>();
  const keysByWorkspace = new Map<string, string>();

  function merge(candidate: {
    readonly name: string;
    readonly origin: SkillOrigin;
    readonly workspace: SkillWorkspaceLocation | null;
    readonly rawPath: string;
    readonly description: string;
    readonly frontmatterInvoke?: SkillCatalogItem["invoke"];
    readonly provider?: {
      readonly instanceId: ProviderInstanceId;
      readonly enabled: boolean;
      readonly invoke: SkillCatalogItem["invoke"];
      readonly descBytes: number | null;
      readonly providerName: string;
    };
  }) {
    const name = canonicalSkillName(candidate.name, candidate.origin);
    const wsKey = workspaceFileKey(candidate.workspace);
    const derivedKey = skillKey(name, candidate.origin, candidate.workspace, candidate.rawPath);
    const key = (wsKey && keysByWorkspace.get(wsKey)) ?? derivedKey;
    const existing = catalog.get(key);
    const candidateWinner = {
      name,
      origin: candidate.origin,
      workspace: candidate.workspace,
      rawPath: candidate.rawPath,
    };

    if (!existing) {
      const providerStates = new Map<ProviderInstanceId, ProviderSkillObservation>();
      if (candidate.provider) {
        recordProviderState(providerStates, candidate.provider.instanceId, {
          enabled: candidate.provider.enabled,
          invoke: candidate.provider.invoke,
          descBytes: candidate.provider.descBytes,
          providerName: candidate.provider.providerName,
        });
      }
      catalog.set(key, {
        key,
        winner: candidateWinner,
        description: candidate.description,
        frontmatterInvoke: candidate.frontmatterInvoke ?? null,
        providerStates,
      });
      if (wsKey) keysByWorkspace.set(wsKey, key);
      return;
    }

    const previous = existing.winner;
    const candidateWins =
      skillOrigins.indexOf(candidate.origin) < skillOrigins.indexOf(previous.origin) ||
      (candidate.origin === previous.origin && candidate.workspace && !previous.workspace);
    if (candidateWins) {
      existing.winner = candidateWinner;
      if (candidate.description) existing.description = candidate.description;
    } else if (!existing.description && candidate.description) {
      existing.description = candidate.description;
    }
    if (candidate.frontmatterInvoke) {
      existing.frontmatterInvoke =
        existing.frontmatterInvoke === "typed" || candidate.frontmatterInvoke === "typed"
          ? "typed"
          : "auto";
    }
    if (candidate.provider) {
      recordProviderState(existing.providerStates, candidate.provider.instanceId, {
        enabled: candidate.provider.enabled,
        invoke: candidate.provider.invoke,
        descBytes: candidate.provider.descBytes,
        providerName: candidate.provider.providerName,
      });
    }
    if (wsKey && !keysByWorkspace.has(wsKey)) keysByWorkspace.set(wsKey, key);
  }

  for (const { name, origin, workspace, rawPath, frontmatter } of input.discovered ?? []) {
    merge({
      name,
      origin,
      workspace,
      rawPath,
      description: frontmatter?.description ?? "",
      ...(frontmatter ? { frontmatterInvoke: frontmatter.invoke } : {}),
    });
  }

  for (const provider of providers) {
    for (const source of [provider, ...(provider.workspaceSnapshots ?? [])]) {
      for (const skill of source.skills) {
        const workspace = resolveSkillWorkspace(skill.path, roots);
        const description =
          normalizeDescription(skill.description) || normalizeDescription(skill.shortDescription);
        merge({
          name: skill.name,
          origin: classifySkillOrigin(skill.path, workspace, input.projects),
          workspace,
          rawPath: skill.path,
          description,
          provider: {
            instanceId: provider.instanceId,
            enabled: skill.enabled,
            invoke: skill.userInvocationOnly ? "typed" : "auto",
            descBytes: description ? utf8ByteLength(description) : null,
            providerName: skill.name.trim(),
          },
        });
      }
    }
  }

  const entries = [...catalog.values()]
    .map((entry) => {
      const { winner, description, providerStates } = entry;
      const descBytes = utf8ByteLength(description);
      const resolvedProviderStates = Object.fromEntries(
        [...providerStates.entries()].map(([providerId, state]) => [
          providerId,
          {
            enabled: state.enabled,
            invoke: entry.frontmatterInvoke === "typed" ? "typed" : state.invoke,
            descBytes: state.descBytes ?? descBytes,
            ...(state.providerName ? { providerName: state.providerName } : {}),
          } satisfies SkillProviderState,
        ]),
      );
      const item: SkillCatalogItem = {
        ...winner,
        id: winner.origin === "repo-local" ? entry.key : `${winner.origin}:${entry.key}`,
        description,
        descBytes,
        providers: [...providerStates.keys()].sort(),
        ...(providerStates.size > 0 ? { providerStates: resolvedProviderStates } : {}),
        invoke: resolveMergedInvoke(entry),
        enabled:
          providerStates.size === 0
            ? true
            : [...providerStates.values()].some((state) => state.enabled),
      };
      return { entry, item };
    })
    .sort(
      (a, b) =>
        normalizedName(a.item.name).localeCompare(normalizedName(b.item.name)) ||
        a.item.origin.localeCompare(b.item.origin) ||
        a.item.id.localeCompare(b.item.id),
    );

  const items = entries.map(({ item }) => item);
  const byOrigin = skillOrigins.map((origin) => ({
    origin,
    ...summarize(items.filter((item) => item.origin === origin)),
  }));
  const providerIds = [...new Set(providers.map((provider) => provider.instanceId))].sort();
  const byProvider = providerIds.map((providerId) => {
    let skillCount = 0;
    let autoSkillCount = 0;
    let typedSkillCount = 0;
    let autoDescBytes = 0;
    for (const { entry, item } of entries) {
      const state = entry.providerStates.get(providerId);
      if (!state) continue;
      skillCount += 1;
      if (!state.enabled) continue;
      const invoke = entry.frontmatterInvoke === "typed" ? "typed" : state.invoke;
      if (invoke === "typed") {
        typedSkillCount += 1;
      } else {
        autoSkillCount += 1;
        autoDescBytes += state.descBytes ?? item.descBytes;
      }
    }
    return { providerId, skillCount, autoSkillCount, typedSkillCount, autoDescBytes };
  });

  return {
    items,
    summary: {
      totalAutoDescBytes: byOrigin.reduce((total, entry) => total + entry.autoDescBytes, 0),
      byOrigin,
      byProvider,
    } satisfies SkillCatalogSummary,
  };
}

function isAuto(item: SkillCatalogItem) {
  return item.enabled && item.invoke === "auto";
}

function summarize(items: readonly SkillCatalogItem[]) {
  const auto = items.filter(isAuto);
  return {
    skillCount: items.length,
    autoSkillCount: auto.length,
    autoDescBytes: auto.reduce((total, item) => total + item.descBytes, 0),
  };
}

export function computeSkillByteSummary(
  items: readonly SkillCatalogItem[],
  providerIds: readonly ProviderInstanceId[] = items.flatMap((item) => item.providers),
): SkillCatalogSummary {
  const byOrigin = skillOrigins.map((origin) => ({
    origin,
    ...summarize(items.filter((item) => item.origin === origin)),
  }));
  const byProvider = [...new Set(providerIds)].sort().map((providerId) => {
    const skills = items.filter((item) => item.providers.includes(providerId));
    return {
      providerId,
      ...summarize(skills),
      typedSkillCount: skills.filter((item) => item.enabled && item.invoke === "typed").length,
    };
  });
  return {
    totalAutoDescBytes: byOrigin.reduce((total, entry) => total + entry.autoDescBytes, 0),
    byOrigin,
    byProvider,
  };
}

function isMissingDirectoryError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\bENOENT\b|no such file|does not exist|not found/i.test(message);
}

async function scan<T>(
  entries: readonly T[],
  signal: AbortSignal | undefined,
  visit: (entry: T) => Promise<DiscoveredWorkspaceSkill[]>,
) {
  const remaining = entries.entries();
  const results: DiscoveredWorkspaceSkill[][] = [];
  let succeeded = 0;
  let firstError: unknown;
  async function worker() {
    for (const [index, entry] of remaining) {
      if (signal?.aborted) return;
      try {
        results[index] = await visit(entry);
        succeeded += 1;
      } catch (error) {
        if (isMissingDirectoryError(error)) {
          succeeded += 1;
        } else if (firstError === undefined) {
          firstError = error;
        }
        results[index] = [];
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, entries.length) }, worker));
  if (entries.length > 0 && succeeded === 0 && firstError !== undefined && !signal?.aborted) {
    throw firstError;
  }
  return results.flat();
}

export async function discoverWorkspaceSkills(
  projects: readonly SkillCatalogProject[],
  io: SkillWorkspaceIo,
  options: {
    readonly hydrateFrontmatter?: boolean;
    readonly signal?: AbortSignal;
  } = {},
) {
  const { signal } = options;
  const skills = await scan(buildSkillDiscoveryTargets(projects), signal, async (target) => {
    const { projectId, cwd, directoryPath, origin } = target;
    const { entries } = await io.listEntries({ cwd, directoryPath }, signal);
    return entries.flatMap((entry) => {
      const name = fileBasename(entry.path);
      if (entry.kind !== "directory" || entry.path !== joinPath(directoryPath, name)) return [];
      const workspace = workspaceLocation(projectId, cwd, entry.path);
      return [{ name, origin, workspace, rawPath: joinPath(cwd, workspace.skillMdPath) }];
    });
  });
  if (options.hydrateFrontmatter === false) return skills;
  return scan(skills, signal, async (skill) => {
    const { workspace, name } = skill;
    const file = await io.readFile(
      { cwd: workspace.cwd, relativePath: workspace.skillMdPath, allowMissing: true },
      signal,
    );
    if (file.exists === false) return [];
    const frontmatter = parseSkillFrontmatter(file.contents);
    return [{ ...skill, name: frontmatter.name ?? name, frontmatter }];
  });
}
