import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildProjectLaunchpadItems } from "./new-task-project-launchpad";
import { buildHomeProjectScopes } from "../home/homeThreadList";

const environmentId = EnvironmentId.make("local");
const projects = Array.from({ length: 8 }, (_, index) => ({
  environmentId,
  id: ProjectId.make(String(index)),
  title: "Project " + index,
  workspaceRoot: "/work/" + index,
  repositoryIdentity: null,
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z",
}));
const scopes = buildHomeProjectScopes({ projects, environmentId, projectGroupingMode: "separate" });
const options = {
  scopes,
  selectedProjectKey: null,
  selectedEnvironmentId: environmentId,
  connectedEnvironmentIds: new Set([environmentId]),
  environmentLabels: new Map([[environmentId, "Laptop"]]),
  scratch: null,
};

describe("buildProjectLaunchpadItems", () => {
  it("offers only scratch when no projects exist and the server supports it", () => {
    expect(buildProjectLaunchpadItems({ ...options, scopes: [] })).toEqual([]);
    expect(
      buildProjectLaunchpadItems({
        ...options,
        scopes: [],
        scratch: { selected: true, subtitle: "Laptop" },
      }),
    ).toEqual([{ kind: "scratch", key: "scratch", selected: true, subtitle: "Laptop" }]);
  });

  it("shows up to four tiles directly without an overflow card", () => {
    const items = buildProjectLaunchpadItems({
      ...options,
      scopes: scopes.slice(0, 4),
      selectedProjectKey: "local:2",
    });
    expect(items).toHaveLength(4);
    expect(items.find((item) => item.kind === "project" && item.selected)).toMatchObject({
      title: "Project 2",
      environmentLabel: "Laptop",
      subtitle: "Laptop",
    });
  });

  it("caps the launchpad to a 2x2 grid with scratch, overflow, and selected project kept visible", () => {
    const selected = scopes[7]!.representative;
    const items = buildProjectLaunchpadItems({
      ...options,
      selectedProjectKey: "local:" + selected.id,
      scratch: { selected: false, subtitle: "Laptop" },
    });
    expect(items).toHaveLength(4);
    expect(items).toMatchObject([
      { kind: "project", key: scopes[0]!.key, selected: false },
      { kind: "project", project: selected, selected: true },
      { kind: "scratch", selected: false },
      { kind: "more", hiddenCount: 6 },
    ]);
  });

  it("disambiguates duplicate project titles on the same host with workspace paths", () => {
    const duplicateProjects = [
      { ...projects[0]!, id: ProjectId.make("a"), title: "api", workspaceRoot: "/work/client/api" },
      {
        ...projects[1]!,
        id: ProjectId.make("b"),
        title: "api",
        workspaceRoot: "/work/internal/api",
      },
    ];
    const duplicateScopes = buildHomeProjectScopes({
      projects: duplicateProjects,
      environmentId,
      projectGroupingMode: "separate",
    });
    const items = buildProjectLaunchpadItems({
      ...options,
      scopes: duplicateScopes,
    });
    expect(items).toMatchObject([
      { kind: "project", title: "api", subtitle: "client/api · Laptop" },
      { kind: "project", title: "api", subtitle: "internal/api · Laptop" },
    ]);
  });
});
