import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import type {
  AgentToolsSkill,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadToolOverrides,
} from "@t3tools/contracts";
import {
  normalizeProjectPathForComparison,
  normalizeProjectPathForDispatch,
} from "@t3tools/shared/path";
import { mergeQuotedTextIntoDraft } from "../issues/issueCitation";
import { buildSkillCopyQuote } from "./skillCitation";
import { canonicalSkillName, resolveSkillWorkspace } from "./skillsCatalog";
import { DEFAULT_SKILL_LIST_FILTER, filterSkillsCatalog } from "./skillsListState";
import type { SkillCatalogItem, SkillCatalogProvider } from "./skillTypes";

export interface PendingSkillOverride {
  readonly skillName: string;
  readonly value: boolean | null;
}

export interface InvokedThreadSkills {
  readonly names: ReadonlySet<string>;
  readonly paths: ReadonlySet<string>;
}

const READ_TOOL_NAMES = new Set([
  "read",
  "read_file",
  "view_file",
  "file_read",
  "readfile",
  "viewfile",
]);

function readInputString(input: unknown, keys: readonly string[]): string | null {
  if (!input || typeof input !== "object") return null;
  const record = input as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function recordInvokedSkillName(names: Set<string>, rawName: string) {
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.startsWith("$") || trimmed.includes("*") || trimmed.includes("%")) return;
  const lower = trimmed.toLowerCase();
  names.add(lower);
  const canonical = canonicalSkillName(trimmed, "t3-pstack").toLowerCase();
  if (canonical) names.add(canonical);
}

function recordSkillPath(names: Set<string>, paths: Set<string>, rawPath: string) {
  const normalized = rawPath.replaceAll("\\", "/").trim();
  const match = /(?:^|[/\\])([^/\\]+)[/\\]SKILL\.md$/i.exec(normalized);
  if (!match?.[1]) return;
  recordInvokedSkillName(names, match[1]);
  paths.add(normalizeProjectPathForComparison(normalized));
}

export function mergeInvokedThreadSkills(
  first: InvokedThreadSkills | null | undefined,
  second: InvokedThreadSkills | null | undefined,
): InvokedThreadSkills {
  const names = new Set<string>(first?.names);
  const paths = new Set<string>(first?.paths);
  for (const name of second?.names ?? []) names.add(name);
  for (const path of second?.paths ?? []) paths.add(path);
  return { names, paths };
}

export function extractInvokedThreadSkills(
  turnItems: readonly ThreadStructureTurnItem[],
): InvokedThreadSkills {
  const names = new Set<string>();
  const paths = new Set<string>();
  for (const item of turnItems) {
    if (item.type === "dynamic_tool") {
      const toolName = item.toolName?.trim().toLowerCase() ?? "";
      if (toolName === "skill") {
        const skillName = readInputString(item.input, ["skill", "name", "skillName"]);
        if (skillName) recordInvokedSkillName(names, skillName);
        continue;
      }
      if (READ_TOOL_NAMES.has(toolName)) {
        const path = readInputString(item.input, [
          "Path",
          "path",
          "file_path",
          "filePath",
          "AbsolutePath",
          "absolute_path",
        ]);
        if (path) recordSkillPath(names, paths, path);
      }
      continue;
    }
    if (item.type === "command_execution") {
      for (const match of item.input.matchAll(
        /(?:^|[\s"'`=:(])((?:[^\s"'`=;()]*[/\\])?([^/\\\s"'`=;()]+)[/\\]SKILL\.md)(?=$|[\s"'`;)&|])/gi,
      )) {
        if (match[1]) recordSkillPath(names, paths, match[1]);
      }
      continue;
    }
    if (item.type === "user_message") {
      const slash = /^[ \t]*\/([a-zA-Z0-9][a-zA-Z0-9:_-]*)(?=\s|$)/.exec(item.text);
      if (slash?.[1]) recordInvokedSkillName(names, slash[1]);
      for (const match of item.text.matchAll(
        /(?:^|[\s([{"'])\$([a-zA-Z0-9][a-zA-Z0-9:_-]*)(?=$|[\s.,!?;:)\]}"'])/g,
      )) {
        if (match[1]) recordInvokedSkillName(names, match[1]);
      }
    }
  }
  return { names, paths };
}

export function providerEnforcesSkillOverrides(driverKind: ProviderDriverKind | null | undefined) {
  return driverKind === "codex" || driverKind === "claudeAgent" || driverKind === "opencode";
}

export function filterToolsForProvider(
  skills: readonly AgentToolsSkill[] | undefined,
  providerId: ProviderInstanceId | null,
): readonly AgentToolsSkill[] {
  if (!skills) return [];
  if (providerId === null) return skills;
  return skills.filter((tool) => tool.providers.includes(providerId));
}

export function resolveThreadSkillName(
  item: Pick<SkillCatalogItem, "name" | "providerStates">,
  providerId: ProviderInstanceId | null,
  tool?: Pick<AgentToolsSkill, "name"> | null,
) {
  if (tool?.name) return tool.name.trim();
  const providerName = providerId ? item.providerStates?.[providerId]?.providerName : undefined;
  return (providerName ?? item.name).trim();
}

export function findThreadSkillTool(
  item: Pick<SkillCatalogItem, "name" | "origin" | "providerStates">,
  providerId: ProviderInstanceId | null,
  providerTools: readonly AgentToolsSkill[],
): AgentToolsSkill | undefined {
  const providerName = providerId
    ? item.providerStates?.[providerId]?.providerName?.trim().toLowerCase()
    : undefined;
  if (providerName) {
    const exactProviderMatch = providerTools.find(
      (tool) => tool.name.trim().toLowerCase() === providerName,
    );
    if (exactProviderMatch) return exactProviderMatch;
  }
  const canonical = item.name.trim().toLowerCase();
  const exactNameMatch = providerTools.find((tool) => tool.name.trim().toLowerCase() === canonical);
  if (exactNameMatch) return exactNameMatch;
  if (item.origin !== "t3-pstack") return undefined;
  return providerTools.find(
    (tool) => canonicalSkillName(tool.name, item.origin).toLowerCase() === canonical,
  );
}

function matchesSkillNameSet(
  item: Pick<SkillCatalogItem, "name" | "origin" | "providerStates">,
  providerId: ProviderInstanceId | null,
  names: ReadonlySet<string>,
) {
  const providerName = providerId
    ? item.providerStates?.[providerId]?.providerName?.trim().toLowerCase()
    : undefined;
  if (providerName && names.has(providerName)) return true;
  const canonical = item.name.trim().toLowerCase();
  if (names.has(canonical)) return true;
  if (item.origin !== "t3-pstack") return false;
  for (const name of names) {
    if (canonicalSkillName(name, item.origin).toLowerCase() === canonical) return true;
  }
  return false;
}

function matchesInvokedPath(item: SkillCatalogItem, invokedPaths: ReadonlySet<string>) {
  if (invokedPaths.size === 0) return false;
  const candidates = [
    item.rawPath,
    item.workspace ? `${item.workspace.cwd}/${item.workspace.skillMdPath}` : null,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const normalized = normalizeProjectPathForComparison(candidate);
    if (invokedPaths.has(normalized)) return true;
    for (const invoked of invokedPaths) {
      if (normalized.endsWith(`/${invoked}`) || invoked.endsWith(`/${normalized}`)) return true;
    }
  }
  return false;
}

export function orderThreadDrawerSkills(input: {
  readonly items: readonly SkillCatalogItem[];
  readonly providerId: ProviderInstanceId | null;
  readonly projectId?: ProjectId | null;
  readonly threadCwd: string | null;
  readonly toolSkillNames?: ReadonlySet<string>;
  readonly disabledSkillNames?: ReadonlySet<string>;
  readonly invokedSkills?: InvokedThreadSkills;
  readonly query: string;
}): { readonly active: readonly SkillCatalogItem[]; readonly other: readonly SkillCatalogItem[] } {
  const {
    items,
    providerId,
    projectId,
    threadCwd,
    toolSkillNames,
    disabledSkillNames,
    invokedSkills,
    query,
  } = input;
  const cwd = threadCwd === null ? null : normalizeProjectPathForComparison(threadCwd);
  const active: SkillCatalogItem[] = [];
  const other: SkillCatalogItem[] = [];
  for (const item of filterSkillsCatalog(items, { ...DEFAULT_SKILL_LIST_FILTER, query })) {
    if (invokedSkills !== undefined) {
      const sameCwd =
        cwd !== null &&
        item.workspace !== null &&
        normalizeProjectPathForComparison(item.workspace.cwd) === cwd;
      const matchedByPath = matchesInvokedPath(item, invokedSkills.paths);
      const matchedByName = matchesSkillNameSet(item, providerId, invokedSkills.names);
      if (matchedByPath) {
        active.push(item);
        continue;
      }
      if (
        item.origin === "repo-local" &&
        cwd !== null &&
        item.workspace !== null &&
        !sameCwd &&
        !(projectId != null && item.workspace.projectId === projectId)
      ) {
        other.push(item);
        continue;
      }
      if (matchedByName) active.push(item);
      else other.push(item);
      continue;
    }
    if (disabledSkillNames && matchesSkillNameSet(item, providerId, disabledSkillNames)) {
      other.push(item);
      continue;
    }
    const matchesTool =
      toolSkillNames !== undefined && matchesSkillNameSet(item, providerId, toolSkillNames);
    const sameCwd =
      cwd !== null &&
      item.workspace !== null &&
      normalizeProjectPathForComparison(item.workspace.cwd) === cwd;
    if (item.origin === "repo-local" && cwd !== null && item.workspace !== null) {
      const sameProjectWorktree =
        projectId != null && item.workspace.projectId === projectId && matchesTool;
      if (!sameCwd && !sameProjectWorktree) {
        other.push(item);
        continue;
      }
    }
    const providerState = providerId !== null ? item.providerStates?.[providerId] : undefined;
    const enabledOnProvider =
      providerId !== null &&
      (providerState !== undefined ? providerState.enabled : item.providers.includes(providerId));
    const inThread =
      providerId !== null
        ? enabledOnProvider || matchesTool || (sameCwd && item.providers.length === 0)
        : matchesTool || sameCwd;
    if (inThread) active.push(item);
    else other.push(item);
  }
  return { active, other };
}

export function resolveSkillForThreadWorkspace(input: {
  readonly skill: SkillCatalogItem;
  readonly providers: readonly SkillCatalogProvider[];
  readonly providerId: ProviderInstanceId | null;
  readonly projectId: ProjectId;
  readonly threadCwd: string | null;
}): SkillCatalogItem {
  const { skill, providers, providerId, projectId, threadCwd } = input;
  if (!threadCwd) return skill;
  const targetCwd = normalizeProjectPathForComparison(threadCwd);
  if (skill.workspace && normalizeProjectPathForComparison(skill.workspace.cwd) === targetCwd) {
    return skill;
  }
  const worktreeRoot = [
    {
      projectId,
      cwd: normalizeProjectPathForDispatch(threadCwd),
      kind: "worktree" as const,
    },
  ];
  const candidateProviders =
    providerId !== null
      ? providers.filter((provider) => provider.instanceId === providerId)
      : providers.filter((provider) => provider.enabled !== false);
  const canonical = skill.name.trim().toLowerCase();
  const providerName = providerId
    ? skill.providerStates?.[providerId]?.providerName?.trim().toLowerCase()
    : undefined;
  for (const provider of candidateProviders) {
    const matchingSnapshots = (provider.workspaceSnapshots ?? []).filter(
      (snapshot) =>
        snapshot.cwd !== undefined && normalizeProjectPathForComparison(snapshot.cwd) === targetCwd,
    );
    const sources = [...matchingSnapshots.map((snapshot) => snapshot.skills), provider.skills];
    for (const providerSkills of sources) {
      for (const candidate of providerSkills) {
        const candidateLower = candidate.name.trim().toLowerCase();
        const candidateCanonical = canonicalSkillName(candidate.name, skill.origin).toLowerCase();
        if (
          candidateLower !== providerName &&
          candidateLower !== canonical &&
          candidateCanonical !== canonical
        ) {
          continue;
        }
        const workspace = resolveSkillWorkspace(candidate.path, worktreeRoot);
        if (workspace) return { ...skill, workspace, rawPath: candidate.path };
      }
    }
  }
  return skill;
}

export function mergePendingSkillOverrides(
  serverOverrides: ThreadToolOverrides | undefined,
  pending: Readonly<Record<string, PendingSkillOverride>>,
): ThreadToolOverrides | undefined {
  const entries = Object.entries(pending);
  if (entries.length === 0) return serverOverrides;
  const skills = Object.fromEntries(
    Object.entries(serverOverrides?.skills ?? {}).filter(
      ([key]) => !(key.toLowerCase() in pending),
    ),
  );
  for (const [, entry] of entries) {
    if (entry.value !== null) skills[entry.skillName] = entry.value;
  }
  return { ...serverOverrides, skills };
}

export function pruneConvergedSkillOverrides(
  serverOverrides: ThreadToolOverrides | undefined,
  pending: Readonly<Record<string, PendingSkillOverride>>,
): Readonly<Record<string, PendingSkillOverride>> {
  const entries = Object.entries(pending);
  if (entries.length === 0) return pending;
  const serverSkills = new Map(
    Object.entries(serverOverrides?.skills ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const remaining: Record<string, PendingSkillOverride> = {};
  for (const [key, entry] of entries) {
    const serverValue = serverSkills.get(key) ?? null;
    if (serverValue !== entry.value) remaining[key] = entry;
  }
  return remaining;
}

export function buildNextSkillToolOverrides(input: {
  readonly current: ThreadToolOverrides | undefined;
  readonly skillName: string;
  readonly nextEnabled: boolean;
  readonly settingsEnabled: boolean;
}): ThreadToolOverrides {
  const { current, skillName, nextEnabled, settingsEnabled } = input;
  const name = skillName.toLowerCase();
  const skills = Object.fromEntries(
    Object.entries(current?.skills ?? {}).filter(([key]) => key.toLowerCase() !== name),
  );
  return {
    ...current,
    skills: nextEnabled === settingsEnabled ? skills : { ...skills, [skillName]: nextEnabled },
  };
}

export function formatDrawerSectionQuote(input: {
  readonly skill: Pick<SkillCatalogItem, "name">;
  readonly filePath: string;
  readonly heading: string;
  readonly body: string;
}) {
  const header = `In \`${input.skill.name.trim()}\` (\`${input.filePath}\`, ## ${input.heading.trim()}):`;
  return `${header}\n${buildSkillCopyQuote({ text: input.body.trim() })}`;
}

export function formatWholeSkillReference(
  skill: Pick<SkillCatalogItem, "name">,
  providerName?: string,
) {
  return `$${(providerName ?? skill.name).trim()} `;
}

export function insertDrawerSnippetIntoDraft(existing: string, snippet: string) {
  if (!snippet.startsWith("$")) return mergeQuotedTextIntoDraft(existing, snippet);
  return `${existing}${existing && !/\s$/.test(existing) ? " " : ""}${snippet}`;
}
