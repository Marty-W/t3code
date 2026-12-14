import type { NavigationState } from "@react-navigation/native";
import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import type { IssueSummary } from "@t3tools/contracts";

import type { IssueParams } from "../issues/issueParams";
import type { SpecEntry } from "./specCatalogState";

export type SpecParams = Omit<IssueParams, "sourceThreadId" | "initialSummary"> & {
  readonly ownerProjectId?: string | null;
  readonly initialSummary?: IssueSummary;
};

export function specParams({ entry, ownerProject }: SpecEntry): SpecParams {
  return {
    environmentId: entry.environmentId,
    projectId: entry.projectId,
    tracker: entry.tracker,
    host: entry.host,
    scope: entry.scope,
    issueKey: entry.key,
    ownerProjectId: ownerProject?.id ?? null,
    initialSummary: entry,
  };
}

export function specParamsKey(params: SpecParams) {
  return [
    params.environmentId,
    params.projectId,
    params.tracker,
    (params.host ?? "").toLowerCase(),
    params.scope.toLowerCase(),
    params.issueKey,
  ].join("\u0000");
}

export function selectedSpecKeyOf(params: object | undefined) {
  const value = params as Partial<Record<keyof SpecParams, unknown>> | undefined;
  if (
    typeof value?.environmentId !== "string" ||
    typeof value.projectId !== "string" ||
    typeof value.tracker !== "string" ||
    typeof value.scope !== "string" ||
    typeof value.issueKey !== "string"
  )
    return null;
  return specParamsKey({
    environmentId: value.environmentId,
    projectId: value.projectId,
    tracker: value.tracker,
    ...(typeof value.host === "string" ? { host: value.host } : {}),
    scope: value.scope,
    issueKey: value.issueKey,
  });
}

export function selectedSpecKey(state: Pick<NavigationState, "routes" | "index">) {
  const route = state.routes[state.index];
  return route?.name === "Spec" ? selectedSpecKeyOf(route.params) : null;
}

export function isSelectedSpecRow(
  selectedKey: string | null | undefined,
  row: EnvironmentIssueEntry,
) {
  return [row.host, ""].some(
    (host) => selectedKey === specParamsKey({ ...row, host, issueKey: row.key }),
  );
}
