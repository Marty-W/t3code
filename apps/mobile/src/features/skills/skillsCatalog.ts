import type { ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import {
  fileBasename,
  normalizeProjectPathForComparison,
  normalizeProjectPathForDispatch,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { parseSkillFrontmatter, utf8ByteLength } from "./skillFrontmatter";
import {
  skillOrigins,
  type DiscoveredWorkspaceSkill,
  type SkillCatalogItem,
  type SkillCatalogProject,
  type SkillCatalogProvider,
  type SkillCatalogSummary,
  type SkillDiscoveryTarget,
  type SkillOrigin,
  type SkillWorkspaceIo,
  type SkillWorkspaceLocation,
} from "./skillTypes";

interface SkillWorkspaceRoot {
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly kind: "workspace-root" | "tracked-folder";
}

function activeProject(project: SkillCatalogProject) {
  return !project.archivedAt && !project.isScratch;
}

function isAgentsProject(project: SkillCatalogProject) {
  return (
    project.title.toLowerCase() === "agents" ||
    fileBasename(project.workspaceRoot).toLowerCase() === "agents"
  );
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

export function buildSkillWorkspaceRoots(projects: readonly SkillCatalogProject[]) {
  const roots: SkillWorkspaceRoot[] = [];
  for (const project of projects.filter(activeProject)) {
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
  return roots.sort(
    (a, b) =>
      b.cwd.length - a.cwd.length ||
      Number(a.kind === "tracked-folder") - Number(b.kind === "tracked-folder"),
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
  for (const { directoryPath, origin } of agentsDirectories) {
    if (
      directory.includes(`/agents/${directoryPath}/`) ||
      (origin === "t3-pstack" && directory.includes(`/${directoryPath}/`)) ||
      (project && isAgentsProject(project) && workspace.relativeDir.startsWith(`${directoryPath}/`))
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

function skillKey(
  name: string,
  origin: SkillOrigin,
  workspace: SkillWorkspaceLocation | null,
  rawPath: string,
) {
  if (origin !== "repo-local") return normalizedName(name);
  return workspace
    ? `repo-local:${workspace.projectId}:${normalizedName(name)}`
    : `repo-local:${normalizeProjectPathForComparison(skillDirectory(rawPath))}`;
}

export function buildSkillsCatalog(input: {
  readonly providers: readonly SkillCatalogProvider[];
  readonly projects: readonly SkillCatalogProject[];
  readonly discovered?: readonly DiscoveredWorkspaceSkill[];
}) {
  const roots = buildSkillWorkspaceRoots(input.projects);
  const providers = input.providers.filter((provider) => provider.enabled !== false);
  const catalog = new Map<string, SkillCatalogItem>();
  function merge(candidate: Omit<SkillCatalogItem, "id" | "descBytes">) {
    const { name, origin, workspace, rawPath } = candidate;
    const key = skillKey(name, origin, workspace, rawPath);
    const previous = catalog.get(key);
    const winner =
      !previous ||
      skillOrigins.indexOf(origin) < skillOrigins.indexOf(previous.origin) ||
      (origin === previous.origin && workspace && !previous.workspace)
        ? candidate
        : previous;
    const description = winner.description || previous?.description || candidate.description;
    catalog.set(key, {
      ...winner,
      id: winner.origin === "repo-local" ? key : `${winner.origin}:${key}`,
      description,
      descBytes: utf8ByteLength(description),
      providers: [...new Set([...(previous?.providers ?? []), ...candidate.providers])].sort(),
      invoke: previous?.invoke === "typed" || candidate.invoke === "typed" ? "typed" : "auto",
      enabled: candidate.enabled || previous?.enabled === true,
    });
  }
  for (const { name, origin, workspace, rawPath, frontmatter } of input.discovered ?? []) {
    merge({
      name,
      origin,
      workspace,
      rawPath,
      description: frontmatter?.description ?? "",
      invoke: frontmatter?.invoke ?? "auto",
      enabled: true,
      providers: [],
    });
  }
  for (const provider of providers) {
    for (const source of [provider, ...(provider.workspaceSnapshots ?? [])]) {
      for (const skill of source.skills) {
        const workspace = resolveSkillWorkspace(skill.path, roots);
        merge({
          name: skill.name.trim(),
          origin: classifySkillOrigin(skill.path, workspace, input.projects),
          workspace,
          rawPath: skill.path,
          description: skill.description?.trim() || skill.shortDescription?.trim() || "",
          invoke: skill.userInvocationOnly ? "typed" : "auto",
          enabled: skill.enabled,
          providers: [provider.instanceId],
        });
      }
    }
  }
  const items = [...catalog.values()].sort(
    (a, b) =>
      normalizedName(a.name).localeCompare(normalizedName(b.name)) ||
      a.origin.localeCompare(b.origin) ||
      a.id.localeCompare(b.id),
  );
  return {
    items,
    summary: computeSkillByteSummary(
      items,
      providers.map((provider) => provider.instanceId),
    ),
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

async function scan<T>(
  entries: readonly T[],
  signal: AbortSignal | undefined,
  visit: (entry: T) => Promise<DiscoveredWorkspaceSkill[]>,
) {
  const remaining = entries.entries();
  const results: DiscoveredWorkspaceSkill[][] = [];
  async function worker() {
    for (const [index, entry] of remaining) {
      if (signal?.aborted) return;
      results[index] = await visit(entry).catch(() => []);
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, entries.length) }, worker));
  return results.flat();
}

export async function discoverWorkspaceSkills(
  projects: readonly SkillCatalogProject[],
  io: SkillWorkspaceIo,
  options: {
    readonly hydrateFrontmatter?: boolean;
    readonly coveredNames?: ReadonlySet<string>;
    readonly signal?: AbortSignal;
  } = {},
) {
  const { signal, coveredNames } = options;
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
  if (!options.hydrateFrontmatter && !coveredNames) return skills;
  return scan(skills, signal, async (skill) => {
    const { workspace, name, origin, rawPath } = skill;
    if (coveredNames?.has(skillKey(name, origin, workspace, rawPath))) return [skill];
    const file = await io.readFile(
      { cwd: workspace.cwd, relativePath: workspace.skillMdPath, allowMissing: true },
      signal,
    );
    if (file.exists === false) return [];
    const frontmatter = parseSkillFrontmatter(file.contents);
    return [{ ...skill, name: frontmatter.name ?? name, frontmatter }];
  });
}
