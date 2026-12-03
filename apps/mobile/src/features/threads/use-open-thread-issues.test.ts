import {
  EnvironmentId,
  IsoDateTime,
  IssueTrackerKind,
  ProjectId,
  TrimmedNonEmptyString,
  type ThreadIssueLink,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { isWorkspaceOverlayRoute } from "../layout/workspace-overlay-routes";
import {
  linkedIssueDisplayLabel,
  linkedIssueRouteParams,
  resolveThreadIssuesTarget,
} from "./linkedIssueNavigation";

function sampleIssue(overrides: Partial<ThreadIssueLink> = {}): ThreadIssueLink {
  return {
    tracker: IssueTrackerKind.make("linear"),
    host: TrimmedNonEmptyString.make("linear.app"),
    scope: TrimmedNonEmptyString.make("AGENTS"),
    key: TrimmedNonEmptyString.make("VIB-1742"),
    projectId: ProjectId.make("mcp:2f550b3b-ea75-4244-9ed8-6e57a2fe6c62"),
    url: TrimmedNonEmptyString.make("https://app.todoist.com/app/task/6j6hpr32CvrM8CXP"),
    source: "agent",
    linkedAt: IsoDateTime.make("2026-12-02T23:00:00.000Z"),
    displayKey: TrimmedNonEmptyString.make("VIB-1742"),
    title: TrimmedNonEmptyString.make("Show and triage vib tickets inside T3 Code"),
    ...overrides,
  };
}

describe("linked thread issues on mobile", () => {
  it("maps a ThreadIssueLink to native Issue route params", () => {
    const link = sampleIssue();
    expect(linkedIssueRouteParams(EnvironmentId.make("env-1"), link, "thread-1")).toEqual({
      environmentId: "env-1",
      projectId: "mcp:2f550b3b-ea75-4244-9ed8-6e57a2fe6c62",
      tracker: "linear",
      host: "linear.app",
      scope: "AGENTS",
      issueKey: "VIB-1742",
      sourceThreadId: "thread-1",
    });
  });

  it("formats scope-prefixed keys once and keeps cross-project VIB keys scoped", () => {
    expect(
      linkedIssueDisplayLabel({
        scope: TrimmedNonEmptyString.make("ENG"),
        displayKey: TrimmedNonEmptyString.make("ENG-42"),
      }),
    ).toBe("ENG-42");
    expect(
      linkedIssueDisplayLabel({
        scope: TrimmedNonEmptyString.make("AGENTS"),
        displayKey: TrimmedNonEmptyString.make("VIB-1742"),
      }),
    ).toBe("AGENTS VIB-1742");
  });

  it("routes one linked issue directly and multiple linked issues to the list sheet", () => {
    const first = sampleIssue();
    const second = sampleIssue({
      key: TrimmedNonEmptyString.make("VIB-1745"),
      displayKey: TrimmedNonEmptyString.make("VIB-1745"),
    });
    expect(resolveThreadIssuesTarget([])).toBeNull();
    expect(resolveThreadIssuesTarget([first])).toEqual({ kind: "single", link: first });
    expect(resolveThreadIssuesTarget([first, second])).toEqual({ kind: "list", count: 2 });
  });

  it("registers ThreadIssues as a workspace overlay route", () => {
    expect(isWorkspaceOverlayRoute("ThreadIssues")).toBe(true);
  });
});
