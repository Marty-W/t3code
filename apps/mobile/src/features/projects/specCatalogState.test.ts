import {
  EnvironmentId,
  IssueTrackerKind,
  ProjectId,
  type IssueListInput,
  type IssueListResult,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeIssue, makeProject } from "./projectTestFixtures";
import {
  classifySpecKind,
  collectSpecEntries,
  fetchClosedPlanningSpecsSweep,
  fetchOpenIssuesSweep,
  filterSpecEntries,
  type SpecStatusFilter,
} from "./specCatalogState";

const labels = (...names: string[]) => names.map((name) => ({ name, color: null }));

describe("planning catalog", () => {
  it("uses planning label priority regardless of label order or case and excludes leaf tasks", () => {
    expect(classifySpecKind(labels("Type/Spec", "WAYFINDER/map"))).toBe("map");
    expect(classifySpecKind(labels("Type/Grilling", "type/spec"))).toBe("spec");
    expect(classifySpecKind(labels("type/grilling"))).toBe("grilling");
    expect(classifySpecKind(labels("type/research"))).toBe("research");
    expect(classifySpecKind(labels("Type/Prototype"))).toBe("prototype");
    expect(collectSpecEntries([makeIssue("VIB-1", { labels: labels("Type/Task") })], [])).toEqual(
      [],
    );
  });

  it("prefers writable, active project copies, then the newest within each environment", () => {
    const api = makeProject("API");
    const old = makeProject("Old", { archivedAt: "2026-03-01" });
    const all = makeIssue("vib-1", {
      scope: "all",
      projectId: ProjectId.make("scratch"),
      updatedAt: "2026-06-01",
    });
    const archived = makeIssue("VIB-1", { projectId: old.id, updatedAt: "2026-05-01" });
    const current = makeIssue("VIB-1", { updatedAt: "2026-02-01" });
    const remote = { ...all, environmentId: EnvironmentId.make("remote") };
    const specs = collectSpecEntries(
      [all, archived, current, makeIssue("VIB-1"), remote],
      [api, old],
    );
    expect(specs.map(({ entry }) => entry)).toEqual([remote, current]);
    expect(specs[0]).toMatchObject({
      normalizedKey: "remote:linear:linear.app:VIB-1",
      writable: false,
      ownerProject: null,
    });
    expect(specs[1]).toMatchObject({
      normalizedKey: "local:linear:linear.app:VIB-1",
      writable: true,
      ownerProject: api,
    });
    expect(collectSpecEntries([archived, all], [old])[0]?.entry).toBe(archived);
  });

  it("keeps ALL-scope rows unowned, scopes their projectKey by environment, and promotes archived sibling specs to their active mother", () => {
    const gateway = makeProject("ai-gateway", {
      workspaceRoot: "/work/ai-gateway",
      archivedAt: "2026-02-01",
    });
    const platform = makeProject("ai-platform", {
      workspaceRoot: "/work/ai-platform",
      trackedFolders: [{ name: "ai-gateway", path: "/work/ai-gateway" }],
    });
    const sharedScopeSpec = makeIssue("VIB-1966", {
      scope: "AI_GATEWAY_OPS",
      projectId: gateway.id,
      projectTitle: gateway.title,
    });
    const allLocal = makeIssue("VIB-107", {
      scope: "all",
      projectId: gateway.id,
      projectTitle: gateway.title,
    });
    const allRemote = {
      ...allLocal,
      environmentId: EnvironmentId.make("remote"),
      scope: "ALL",
    };
    const specs = collectSpecEntries([sharedScopeSpec, allLocal, allRemote], [gateway, platform]);
    const promoted = specs.find(({ entry }) => entry.key === "VIB-1966")!;
    expect(promoted).toMatchObject({ ownerProject: platform, writable: true });
    expect(
      filterSpecEntries(specs, { status: "all", query: "", projectKey: "local:ai-platform" }),
    ).toEqual([promoted]);
    expect(
      filterSpecEntries(specs, { status: "all", query: "", projectKey: "local:scope:ALL" }).map(
        ({ entry }) => entry.environmentId,
      ),
    ).toEqual([EnvironmentId.make("local")]);
    expect(
      specs
        .filter(({ isAllScope }) => isAllScope)
        .every(({ ownerProject }) => ownerProject === null),
    ).toBe(true);
  });

  it("keeps distinct numeric issues across different GitHub repositories", () => {
    const api = makeProject("RepoA");
    const web = makeProject("RepoB");
    const ghA = makeIssue("7", {
      tracker: IssueTrackerKind.make("github"),
      host: "github.com",
      scope: "acme/api",
      displayKey: "#7",
      projectId: api.id,
      projectTitle: api.title,
    });
    const ghB = makeIssue("7", {
      tracker: IssueTrackerKind.make("github"),
      host: "github.com",
      scope: "acme/web",
      displayKey: "#7",
      projectId: web.id,
      projectTitle: web.title,
    });
    expect(collectSpecEntries([ghA, ghB], [api, web]).map(({ entry }) => entry.scope)).toEqual([
      "acme/api",
      "acme/web",
    ]);
  });

  it("keeps Todo, In Progress, and Parked open-only, separates canceled rows and restricts grilling to active work", () => {
    const entries = [
      "Todo",
      "Triage",
      "Backlog",
      "IN PROGRESS",
      "Parked",
      "Canceled",
      "Dropped",
      "Done",
    ].map((name, index) =>
      makeIssue(`VIB-${index}`, {
        labels: index >= 3 ? labels("Type/Grilling") : labels("Type/Spec"),
        state: {
          name,
          category: index >= 5 ? "closed" : "open",
          ...(name === "Dropped" && { closeReason: "canceled" }),
        },
      }),
    );
    const closedTodo = makeIssue("VIB-99", {
      labels: labels("Type/Spec"),
      state: { name: "Todo", category: "closed" },
    });
    const specs = collectSpecEntries([...entries, closedTodo], []);
    const statuses = (status: SpecStatusFilter, query = "") =>
      filterSpecEntries(specs, { status, query, projectKey: null }).map((s) => s.statusName);
    expect(statuses("active")).toEqual(["Todo", "Triage", "Backlog", "IN PROGRESS"]);
    expect(statuses("todo")).toEqual(["Todo"]);
    expect(statuses("in-progress")).toEqual(["IN PROGRESS"]);
    expect(statuses("grilling")).toEqual(["IN PROGRESS"]);
    expect(statuses("parked")).toEqual(["Parked"]);
    expect(statuses("canceled")).toEqual(["Canceled", "Dropped"]);
    expect(statuses("all", "GRILLING")).toEqual([
      "IN PROGRESS",
      "Parked",
      "Canceled",
      "Dropped",
      "Done",
    ]);
    expect(statuses("all", "vib-1")).toEqual(["Triage"]);
  });
});

function page(overrides: Partial<IssueListResult>): IssueListResult {
  return { entries: [], errors: [], trackers: [], viewers: {}, nextCursors: {}, ...overrides };
}

describe("issue sweeps", () => {
  it("drains per-scope cursors and keeps open non-planning issues for Sort", async () => {
    const inputs: IssueListInput[] = [];
    const cursors = { "linear.app ALL": "a", "linear.app API": "b" };
    const triage = makeIssue("VIB-2", { labels: [], state: { category: "open", name: "Triage" } });
    const result = await fetchOpenIssuesSweep(async (input) => {
      inputs.push(input);
      return input.cursors
        ? page({ entries: [triage] })
        : page({ entries: [makeIssue("VIB-1")], nextCursors: cursors });
    });
    expect(inputs).toEqual([
      { state: "open", limit: 200 },
      { state: "open", limit: 200, cursors },
    ]);
    expect(result).toEqual({ entries: [makeIssue("VIB-1"), triage], errors: [], truncated: false });
  });

  it("bounds a continuing result and reports that it is incomplete", async () => {
    let count = 0;
    const result = await fetchOpenIssuesSweep(async () =>
      page({ entries: [makeIssue(`VIB-${++count}`)], nextCursors: { ALL: String(count) } }),
    );
    expect(result.entries).toHaveLength(10);
    expect(result.truncated).toBe(true);
  });

  it("stops a failed scope without losing other scopes or re-requesting its stuck cursor", async () => {
    const requests: IssueListInput[] = [];
    const result = await fetchOpenIssuesSweep(async (input) => {
      requests.push(input);
      if (!input.cursors) return page({ nextCursors: { API: "1", ALL: "2" } });
      if (input.cursors.ALL === "2")
        return page({
          errors: [{ projectId: ProjectId.make("api"), projectTitle: "API", message: "offline" }],
          nextCursors: { API: "1", ALL: "3" },
        });
      return page({ entries: [makeIssue("VIB-3")] });
    });
    expect(requests[2]?.cursors).toEqual({ ALL: "3" });
    expect(result).toEqual({
      entries: [makeIssue("VIB-3")],
      errors: ["API: offline"],
      truncated: true,
    });
  });

  it("marks page-0 scope errors as truncated", async () => {
    const result = await fetchOpenIssuesSweep(async () =>
      page({
        errors: [{ projectId: ProjectId.make("api"), projectTitle: "API", message: "offline" }],
      }),
    );
    expect(result).toEqual({ entries: [], errors: ["API: offline"], truncated: true });
  });

  it("sweeps closed issues one label at a time and keeps results after a failed continuation", async () => {
    const inputs: IssueListInput[] = [];
    const result = await fetchClosedPlanningSpecsSweep(async (input) => {
      inputs.push(input);
      if (input.cursors) throw new Error("offline");
      return page({
        entries: [makeIssue(input.labels![0]!)],
        nextCursors: input.labels?.[0] === "Type/Spec" ? { API: "more" } : {},
      });
    });
    expect(
      inputs.every(
        ({ labels, state, limit }) => labels?.length === 1 && state === "closed" && limit === 200,
      ),
    ).toBe(true);
    expect(result.entries.map(({ key }) => key)).toEqual([
      "Type/Spec",
      "wayfinder/map",
      "Type/Grilling",
      "Type/Research",
      "Type/Prototype",
    ]);
    expect(result.errors).toEqual(["offline"]);
    expect(result.truncated).toBe(true);
  });
});
