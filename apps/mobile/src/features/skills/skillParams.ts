import type { NavigationState } from "@react-navigation/native";
import type { SkillCatalogItem } from "./skillTypes";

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

export function selectedSkillKeyOf(params: object | undefined): string | null {
  if (!params || !("environmentId" in params) || !("skillId" in params)) return null;
  const { environmentId, skillId } = params;
  return typeof environmentId === "string" && typeof skillId === "string"
    ? skillParamsKey({ environmentId, skillId })
    : null;
}

export function selectedSkillKey(state: Pick<NavigationState, "routes" | "index">): string | null {
  for (let index = state.index; index >= 0; index--) {
    const route = state.routes[index];
    if (!route) continue;
    if (route.name === "Home" || !route.name.startsWith("Skill")) return null;
    const key = selectedSkillKeyOf(route.params);
    if (key !== null || route.name === "Skill") return key;
  }
  return null;
}

export function isSelectedSkillRow(
  selectedKey: string | null | undefined,
  environmentId: string,
  skillId: string,
): boolean {
  return selectedKey === skillParamsKey({ environmentId, skillId });
}
