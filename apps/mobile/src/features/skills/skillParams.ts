import type { NavigationState } from "@react-navigation/native";
import { skillParamsKey } from "@t3tools/client-runtime/skills/params";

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
