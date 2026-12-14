import type {
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadToolOverrides,
} from "@t3tools/contracts";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { mergeQuotedTextIntoDraft } from "../issues/issueCitation";
import { buildSkillCopyQuote } from "./skillCitation";
import { DEFAULT_SKILL_LIST_FILTER, filterSkillsCatalog } from "./skillsListState";
import type { SkillCatalogItem } from "./skillTypes";

export function providerEnforcesSkillOverrides(driverKind: ProviderDriverKind | null | undefined) {
  return driverKind === "codex" || driverKind === "claudeAgent" || driverKind === "opencode2";
}

export function orderThreadDrawerSkills(input: {
  readonly items: readonly SkillCatalogItem[];
  readonly providerId: ProviderInstanceId | null;
  readonly threadCwd: string | null;
  readonly toolSkillNames?: ReadonlySet<string>;
  readonly query: string;
}): { readonly active: readonly SkillCatalogItem[]; readonly other: readonly SkillCatalogItem[] } {
  const { items, providerId, threadCwd, toolSkillNames, query } = input;
  const cwd = threadCwd === null ? null : normalizeProjectPathForComparison(threadCwd);
  const active: SkillCatalogItem[] = [];
  const other: SkillCatalogItem[] = [];
  for (const item of filterSkillsCatalog(items, { ...DEFAULT_SKILL_LIST_FILTER, query })) {
    const inThread =
      (providerId !== null &&
        item.providers.includes(providerId) &&
        item.providerStates?.[providerId]?.enabled !== false) ||
      toolSkillNames?.has(item.name.toLowerCase()) ||
      (cwd !== null &&
        item.workspace !== null &&
        normalizeProjectPathForComparison(item.workspace.cwd) === cwd);
    if (inThread) active.push(item);
    else other.push(item);
  }
  return { active, other };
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

export function formatWholeSkillReference(skill: Pick<SkillCatalogItem, "name">) {
  return `$${skill.name.trim()} `;
}

export function insertDrawerSnippetIntoDraft(existing: string, snippet: string) {
  if (!snippet.startsWith("$")) return mergeQuotedTextIntoDraft(existing, snippet);
  return `${existing}${existing && !/\s$/.test(existing) ? " " : ""}${snippet}`;
}
