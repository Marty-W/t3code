import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildProjectDirectory } from "./projectDirectoryState";
import { makeIssue, makeProject } from "./projectTestFixtures";
import { deriveSortHygiene } from "./sortHygieneState";
import { collectSpecEntries } from "./specCatalogState";
import { makeThreadShellFixture } from "../../test-fixtures";

const nowMs = Date.parse("2026-03-01T00:00:00Z");
const archivedAt = "2026-01-02T00:00:00Z";

describe("Sort hygiene", () => {
  it("flags standalone archived projects with active specs or direct threads, excludes mother-owned shared scopes and ALL-only rows, and clears after parking and settlement", () => {
    const api = makeProject("API", { archivedAt });
    const lib = makeProject("Lib", { archivedAt });
    const app = makeProject("App", { trackedFolders: [{ name: "Lib", path: lib.workspaceRoot }] });
    const projects = [api, lib, app];
    const thread = makeThreadShellFixture({ environmentId: lib.environmentId, projectId: lib.id });
    const archivedSpec = makeIssue("VIB-1", {
      scope: "API",
      projectId: api.id,
      projectTitle: api.title,
      updatedAt: "2026-02-20",
    });
    const sharedMotherSpec = makeIssue("VIB-2", {
      scope: "SHARED",
      projectId: lib.id,
      projectTitle: lib.title,
      updatedAt: "2026-02-20",
    });
    const allOnlySpec = makeIssue("VIB-3", {
      scope: "ALL",
      projectId: api.id,
      projectTitle: api.title,
      updatedAt: "2026-02-20",
    });
    const specs = collectSpecEntries([archivedSpec, sharedMotherSpec, allOnlySpec], projects);
    const state = deriveSortHygiene({
      directory: buildProjectDirectory(projects, [thread]),
      specs,
      openIssues: [],
      nowMs,
    });
    expect(state.mismatches).toEqual([
      {
        project: api,
        openSpecs: specs.filter(({ entry }) => entry.key === "VIB-1"),
        unsettledThreads: [],
      },
      { project: lib, openSpecs: [], unsettledThreads: [thread] },
    ]);
    expect(state.quietProjects).toEqual([]);
    expect(state.totalCount).toBe(2);

    const refreshed = deriveSortHygiene({
      directory: buildProjectDirectory(projects, [
        { ...thread, settledAt: "2026-02-21", updatedAt: "2026-02-21" },
      ]),
      specs: collectSpecEntries(
        [
          { ...archivedSpec, state: { category: "open", name: "Parked" } },
          sharedMotherSpec,
          allOnlySpec,
        ],
        projects,
      ),
      openIssues: [],
      nowMs,
    });
    expect(refreshed.totalCount).toBe(0);
  });

  it("uses strict 21- and 30-day cutoffs, ignores invalid dates and counts only open Todo and In Progress specs", () => {
    const old = makeProject("Quiet", { updatedAt: "2026-01-29T23:59:59.999Z" });
    const boundary = makeProject("Recent", { updatedAt: "2026-01-30T00:00:00Z" });
    const specs = collectSpecEntries(
      [
        makeIssue("VIB-1", { updatedAt: "2026-02-08T00:00:00Z" }),
        makeIssue("VIB-2", { updatedAt: "2026-02-07T23:59:59.999Z" }),
        makeIssue("VIB-3", { state: { category: "open", name: "In Progress" } }),
        makeIssue("VIB-4", { state: { category: "open", name: "Backlog" } }),
        makeIssue("VIB-5", { state: { category: "closed", name: "Todo" } }),
        makeIssue("VIB-6", { updatedAt: "invalid" }),
      ],
      [],
    );
    const state = deriveSortHygiene({
      directory: buildProjectDirectory([old, boundary], []),
      specs,
      openIssues: [],
      nowMs,
    });
    expect(state.staleSpecs.map(({ entry }) => entry.key)).toEqual(["VIB-2", "VIB-3"]);
    expect(state.quietProjects).toEqual([
      { project: old, lastActivityAtMs: Date.parse(old.updatedAt), inactiveDays: 30 },
    ]);
    expect(state.totalCount).toBe(3);
  });

  it("counts triage groups rather than issues, preferring writable rows across scopes but not environments", () => {
    const project = makeProject("API", { updatedAt: "2026-02-21" });
    const triage = makeIssue("VIB-1", { state: { name: "TRIAGE", category: "open" } });
    const all = { ...triage, key: "vib-1", scope: "ALL", projectId: ProjectId.make("scratch") };
    const remote = { ...triage, environmentId: EnvironmentId.make("remote") };
    const other = {
      ...triage,
      key: "VIB-2",
      projectId: ProjectId.make("docs"),
      projectTitle: "Docs",
    };
    const second = { ...triage, key: "VIB-3" };
    const state = deriveSortHygiene({
      directory: buildProjectDirectory([project], []),
      specs: [],
      nowMs,
      openIssues: [
        all,
        other,
        remote,
        triage,
        second,
        all,
        makeIssue("VIB-4"),
        makeIssue("VIB-5", { state: { category: "closed", name: "Triage" } }),
      ],
    });
    expect(state.triageBacklogs).toMatchObject([
      { project, count: 2, issues: [triage, second] },
      { project: null, count: 1, issues: [remote] },
      { project: null, count: 1, issues: [other] },
    ]);
    expect(state.totalCount).toBe(3);
  });
});
