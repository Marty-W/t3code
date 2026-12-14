import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildProjectDirectory,
  filterProjectDirectory,
  normalizeProjectPath,
  type ProjectDirectoryFilter,
} from "./projectDirectoryState";
import { makeProject } from "./projectTestFixtures";
import { makeThreadShellFixture } from "../../test-fixtures";

const archivedAt = "2026-02-01T00:00:00Z";
const trackedFolders = [{ name: "Companion", path: "/src//lib/" }];

describe("project directory", () => {
  it("orders each section, keeps archived pins out of active and excludes scratch", () => {
    const projects = [
      makeProject("Zip"),
      makeProject("Alpha"),
      makeProject("Docs", { pinnedAt: archivedAt }),
      makeProject("Archived", { archivedAt, pinnedAt: archivedAt }),
      makeProject("Scratch", { isScratch: true }),
      makeProject("Book", { pinnedAt: archivedAt }),
      makeProject("Wiki", { pinnedAt: "2026-04-01T00:00:00Z" }),
    ];
    const entries = buildProjectDirectory(projects, []);
    expect(entries.map(({ project }) => project.title)).toEqual([
      "Wiki",
      "Book",
      "Docs",
      "Alpha",
      "Zip",
      "Archived",
    ]);
    const groups = filterProjectDirectory(entries, { scope: "all", query: "" });
    expect(groups.pinned.map(({ project }) => project.title)).toEqual(["Wiki", "Book", "Docs"]);
    expect(groups.active.map(({ project }) => project.title)).toEqual(["Alpha", "Zip"]);
    expect(groups.archived.map(({ project }) => project.title)).toEqual(["Archived"]);
  });

  it("combines category and cluster filters with sibling, project and path search", () => {
    const api = makeProject("API", { workspaceRoot: "C:\\Work\\api", trackedFolders });
    const old = makeProject("Old", {
      workspaceRoot: "/workspaces/legacy",
      archivedAt,
      trackedFolders,
    });
    const entries = buildProjectDirectory([api, old], []);
    const search = (scope: ProjectDirectoryFilter, query = "") => {
      const { pinned, active, archived } = filterProjectDirectory(entries, { scope, query });
      return [...pinned, ...active, ...archived].map(({ project }) => project.title);
    };
    expect(search("clusters", "COMPANION")).toEqual(["API", "Old"]);
    expect(search("active", "lib")).toEqual(["API"]);
    expect(search("archived", "Legacy")).toEqual(["Old"]);
    expect(search("work", "api")).toEqual(["API"]);
    expect(search("personal")).toEqual(["Old"]);
    expect(normalizeProjectPath("///")).toBe("/");
  });

  it("rolls archived siblings up once within an environment, keeping their own open threads", () => {
    const api = makeProject("API", {
      trackedFolders: [...trackedFolders, { name: "Alias", path: "/src/lib" }],
    });
    const lib = makeProject("Lib", { workspaceRoot: "\\src\\lib", archivedAt });
    const remote = { ...lib, environmentId: EnvironmentId.make("remote") };
    const active = makeProject("Copy", { workspaceRoot: lib.workspaceRoot });
    const local = makeThreadShellFixture({
      id: ThreadId.make("local"),
      environmentId: api.environmentId,
      projectId: api.id,
    });
    const sibling = {
      ...local,
      id: ThreadId.make("sibling"),
      projectId: lib.id,
      updatedAt: "2026-01-02T00:00:00Z",
    };
    const recent = "2026-01-20T00:00:00Z";
    const directory = buildProjectDirectory(
      [lib, api, remote, active],
      [
        local,
        sibling,
        { ...sibling, environmentId: remote.environmentId, updatedAt: archivedAt },
        { ...local, projectId: active.id, id: ThreadId.make("other") },
        { ...sibling, id: ThreadId.make("settled"), settledAt: recent, updatedAt: recent },
        { ...sibling, id: ThreadId.make("manual"), settledOverride: "settled" },
        { ...sibling, id: ThreadId.make("archived"), archivedAt },
        { ...sibling, id: ThreadId.make("deleted"), deletedAt: archivedAt, updatedAt: archivedAt },
        {
          ...sibling,
          id: ThreadId.make("child"),
          lineage: {
            rootThreadId: sibling.id,
            parentThreadId: sibling.id,
            relationshipToParent: "subagent",
          },
        },
        {
          ...sibling,
          id: ThreadId.make("wf-step"),
          lineage: {
            rootThreadId: ThreadId.make("wf-step"),
            parentThreadId: null,
            relationshipToParent: null,
            workflowStep: true,
          },
        },
        {
          ...sibling,
          id: ThreadId.make("forked"),
          updatedAt: "2026-01-03T00:00:00Z",
          lineage: {
            rootThreadId: sibling.id,
            parentThreadId: sibling.id,
            relationshipToParent: "fork",
          },
        },
      ],
    );
    const mother = directory.find(({ project }) => project === api)!;
    expect(mother.directOpenThreads).toEqual([local]);
    expect(
      mother.rolledUpOpenThreads.map(({ thread, viaSibling }) => [
        thread.id,
        viaSibling?.projectId ?? null,
      ]),
    ).toEqual([
      [ThreadId.make("forked"), lib.id],
      [sibling.id, lib.id],
      [local.id, null],
    ]);
    expect(mother.latestActivityAtMs).toBe(Date.parse(recent));
    const archived = directory.find(({ project }) => project === lib)!;
    expect(archived.motherProject).toEqual({ id: api.id, title: api.title });
    expect(archived.directOpenThreads.map(({ id }) => id)).toEqual([
      ThreadId.make("forked"),
      sibling.id,
    ]);
    expect(directory.find(({ project }) => project === remote)?.motherProject).toBeNull();
  });
});
