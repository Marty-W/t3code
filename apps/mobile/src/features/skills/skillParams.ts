import type { NavigationState } from "@react-navigation/native";
import type { SkillCatalogItem } from "./skillTypes";

export type SkillParams = {
  readonly environmentId: string;
  readonly skillId: string;
  readonly initialFile?: string;
  readonly sourceThreadId?: string;
  readonly initialSummary?: SkillCatalogItem;
};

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
  const route = state.routes[state.index];
  return route?.name === "Skill" ? selectedSkillKeyOf(route.params) : null;
}

export function isSelectedSkillRow(
  selectedKey: string | null | undefined,
  environmentId: string,
  skillId: string,
): boolean {
  return selectedKey === skillParamsKey({ environmentId, skillId });
}
