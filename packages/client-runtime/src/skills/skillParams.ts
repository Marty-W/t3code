import type { SkillCatalogItem } from "./skillTypes.ts";

export type SkillParams = {
  readonly environmentId: string;
  readonly skillId: string;
  readonly skillName?: string;
  readonly skillPath?: string;
  readonly initialFile?: string;
  readonly sourceThreadId?: string;
  readonly sourceProjectId?: string;
  readonly initialSummary?: SkillCatalogItem;
};

export function skillChipParams(
  environmentId: string,
  skill: { readonly name: string; readonly path?: string },
  sourceThreadId?: string,
  sourceProjectId?: string,
): SkillParams {
  return {
    environmentId,
    skillId: skill.path ? `path:${skill.path}` : `name:${skill.name}`,
    skillName: skill.name,
    ...(skill.path ? { skillPath: skill.path } : {}),
    ...(sourceThreadId ? { sourceThreadId } : {}),
    ...(sourceProjectId ? { sourceProjectId } : {}),
  };
}

export function skillParamsKey(params: Pick<SkillParams, "environmentId" | "skillId">): string {
  return `${params.environmentId}\u0000${params.skillId}`;
}

export function isSelectedSkillRow(
  selectedKey: string | null | undefined,
  environmentId: string,
  skillId: string,
): boolean {
  return selectedKey === skillParamsKey({ environmentId, skillId });
}
