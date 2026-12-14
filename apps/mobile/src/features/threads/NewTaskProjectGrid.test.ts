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

  it("shows all six projects without a redundant picker", () => {
    const items = buildProjectLaunchpadItems({
      ...options,
      scopes: scopes.slice(0, 6),
      selectedProjectKey: "local:2",
    });
    expect(items).toHaveLength(6);
    expect(items.find((item) => item.kind === "project" && item.selected)).toMatchObject({
      title: "Project 2",
      environmentLabel: "Laptop",
    });
  });

  it("keeps the selected project in the sixth slot and counts the displaced project", () => {
    const selected = scopes[7]!.representative;
    const items = buildProjectLaunchpadItems({
      ...options,
      selectedProjectKey: "local:" + selected.id,
      scratch: { selected: false, subtitle: "Laptop" },
    });
    expect(items.slice(0, 5).map((item) => item.key)).toEqual(
      scopes.slice(0, 5).map((scope) => scope.key),
    );
    expect(items.slice(5)).toMatchObject([
      { kind: "project", project: selected, selected: true },
      { kind: "scratch", selected: false },
      { kind: "more", hiddenCount: 2 },
    ]);
  });
});
