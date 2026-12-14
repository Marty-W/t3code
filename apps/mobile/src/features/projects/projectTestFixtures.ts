import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, IssueTrackerKind, ProjectId } from "@t3tools/contracts";

const timestamp = "2026-01-01T00:00:00.000Z";

export function makeProject(
  title: string,
  overrides: Partial<EnvironmentProject> = {},
): EnvironmentProject {
  return {
    id: ProjectId.make(title.toLowerCase()),
    environmentId: EnvironmentId.make("local"),
    title,
    workspaceRoot: `/src/${title}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

export function makeIssue(
  key: string,
  overrides: Partial<EnvironmentIssueEntry> = {},
): EnvironmentIssueEntry {
  return {
    environmentId: EnvironmentId.make("local"),
    projectId: ProjectId.make("api"),
    projectTitle: "API",
    tracker: IssueTrackerKind.make("linear"),
    host: "linear.app",
    scope: "API",
    key,
    displayKey: key,
    title: `Plan ${key}`,
    url: `https://linear.app/vib/issue/${key}`,
    author: null,
    state: { category: "open", name: "Todo" },
    createdAt: timestamp,
    updatedAt: timestamp,
    closedAt: null,
    assignees: [],
    labels: [{ name: "Type/Spec", color: null }],
    commentCount: 0,
    ...overrides,
  };
}
