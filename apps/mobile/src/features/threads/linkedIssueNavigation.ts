import type { EnvironmentId, ThreadIssueLink } from "@t3tools/contracts";

import type { IssueParams } from "../issues/issueParams";

export function linkedIssueRouteParams(
  environmentId: EnvironmentId | string,
  link: ThreadIssueLink,
  sourceThreadId?: string,
): IssueParams {
  return {
    environmentId: String(environmentId),
    projectId: String(link.projectId),
    tracker: link.tracker,
    host: link.host,
    scope: link.scope,
    issueKey: link.key,
    ...(sourceThreadId ? { sourceThreadId } : {}),
  };
}

export function linkedIssueDisplayLabel(link: Pick<ThreadIssueLink, "displayKey" | "scope">) {
  return link.displayKey.startsWith(`${link.scope}-`)
    ? link.displayKey
    : `${link.scope} ${link.displayKey}`;
}

export function resolveThreadIssuesTarget(
  issues: ReadonlyArray<ThreadIssueLink> | undefined,
):
  | { readonly kind: "single"; readonly link: ThreadIssueLink }
  | { readonly kind: "list"; readonly count: number }
  | null {
  if (!issues || issues.length === 0) return null;
  if (issues.length === 1 && issues[0]) {
    return { kind: "single", link: issues[0] };
  }
  return { kind: "list", count: issues.length };
}
