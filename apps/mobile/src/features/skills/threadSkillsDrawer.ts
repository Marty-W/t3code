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

export function orderThreadDrawerSkills(input: {
  readonly items: readonly SkillCatalogItem[];
  readonly providerId: ProviderInstanceId | null;
  readonly projectId?: ProjectId | null;
  readonly threadCwd: string | null;
  readonly toolSkillNames?: ReadonlySet<string>;
  readonly disabledSkillNames?: ReadonlySet<string>;
  readonly query: string;
}): { readonly active: readonly SkillCatalogItem[]; readonly other: readonly SkillCatalogItem[] } {
  const { items, providerId, projectId, threadCwd, toolSkillNames, disabledSkillNames, query } =
    input;
  const cwd = threadCwd === null ? null : normalizeProjectPathForComparison(threadCwd);
  const active: SkillCatalogItem[] = [];
  const other: SkillCatalogItem[] = [];
  for (const item of filterSkillsCatalog(items, { ...DEFAULT_SKILL_LIST_FILTER, query })) {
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
