import type { NavigationState } from "@react-navigation/native";

export type ProjectParams = {
  readonly environmentId: string;
  readonly projectId: string;
};

export function projectParamsKey({ environmentId, projectId }: ProjectParams): string {
  return `${environmentId}\u0000${projectId}`;
}

export function selectedProjectKeyOf(params: object | undefined): string | null {
  if (!params || !("environmentId" in params) || !("projectId" in params)) return null;
  const { environmentId, projectId } = params;
  return typeof environmentId === "string" && typeof projectId === "string"
    ? projectParamsKey({ environmentId, projectId })
    : null;
}

export function selectedProjectKey(
  state: Pick<NavigationState, "routes" | "index">,
): string | null {
  const route = state.routes[state.index];
  return route?.name === "Project" ? selectedProjectKeyOf(route.params) : null;
}

export function isSelectedProjectRow(
  selectedKey: string | null | undefined,
  environmentId: string,
  projectId: string,
): boolean {
  return selectedKey === projectParamsKey({ environmentId, projectId });
}
