import type { SkillCatalogItem, SkillWorkspaceIo } from "@t3tools/client-runtime/skills/types";
import { ProjectId } from "@t3tools/contracts";
import { act, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";
import { useSkillDocumentWithIo } from "./useSkillDocumentWithIo";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function local(name: string): SkillCatalogItem {
  const relativeDir = "skills/core/" + name;
  return {
    id: "core:" + name,
    name,
    origin: "core",
    rawPath: "/agents/" + relativeDir,
    workspace: {
      projectId: ProjectId.make("agents"),
      cwd: "/agents",
      relativeDir,
      skillMdPath: relativeDir + "/SKILL.md",
    },
    description: "",
    descBytes: 0,
    providers: [],
    enabled: true,
    invoke: "auto",
  };
}

function setup(io: SkillWorkspaceIo) {
  const root = createRoot(document.createElement("div"));
  let current: ReturnType<typeof useSkillDocumentWithIo>;
  function Probe({
    skill,
    initialFilePath,
  }: {
    skill: SkillCatalogItem | null;
    initialFilePath?: string;
  }) {
    const document = useSkillDocumentWithIo({ skill, io, initialFilePath });
    useLayoutEffect(() => {
      current = document;
    });
    return null;
  }
  return {
    get document() {
      return current;
    },
    render: (skill: SkillCatalogItem | null, initialFilePath?: string) =>
      act(async () => root.render(<Probe skill={skill} initialFilePath={initialFilePath} />)),
    [Symbol.dispose]() {
      act(() => root.unmount());
    },
  };
}

it("switches files, refreshes the selected file and clears it without I/O for metadata-only skills", async () => {
  const skill = local("recall");
  const file = "skills/core/recall/guide.md";
  let guide = "First";
  let calls = 0;
  using probe = setup({
    async listEntries() {
      calls++;
      return { entries: [{ kind: "file", path: file }], truncated: false };
    },
    async readFile({ relativePath }) {
      calls++;
      const contents = relativePath === file ? guide : "# Recall";
      return { relativePath, contents, byteLength: contents.length, truncated: false };
    },
  });
  await probe.render(skill);
  expect(probe.document.state).toMatchObject({
    status: "ready",
    body: "# Recall",
    activeFilePath: "skills/core/recall/SKILL.md",
    supportingFiles: [{ relativePath: file }],
  });
  await act(async () => probe.document.selectFile(file));
  expect(probe.document.state).toMatchObject({
    status: "ready",
    activeFilePath: file,
    body: "First",
  });
  guide = "Updated";
  await act(async () => probe.document.refresh());
  expect(probe.document.state).toMatchObject({
    status: "ready",
    activeFilePath: file,
    body: "Updated",
  });
  const before = calls;
  await probe.render({ ...skill, origin: "external", workspace: null });
  expect(probe.document.state).toMatchObject({
    status: "metadata-only",
    reason: "outside-known-workspaces",
  });
  expect(probe.document.activeFilePath).toBeNull();
  await probe.render(null);
  expect(probe.document.state).toEqual({ status: "idle" });
  expect(calls).toBe(before);
  await probe.render(skill, file);
  expect(probe.document.state).toMatchObject({
    status: "ready",
    activeFilePath: file,
    body: "Updated",
  });
  await act(async () => probe.document.selectFile("skills/core/recall/SKILL.md"));
  expect(probe.document.state).toMatchObject({ status: "ready", body: "# Recall" });
});

it("abandons a pending skill read even if the old transport completes after the switch", async () => {
  const pending = Promise.withResolvers<string>();
  const signals: AbortSignal[] = [];
  using probe = setup({
    async listEntries() {
      return { entries: [], truncated: false };
    },
    async readFile({ relativePath }, signal) {
      if (signal) signals.push(signal);
      const contents = relativePath.includes("/slow/") ? await pending.promise : "# New";
      return { relativePath, contents, byteLength: contents.length, truncated: false };
    },
  });
  await probe.render(local("slow"));
  expect(probe.document.state.status).toBe("loading");
  await probe.render(local("new"));
  expect(signals[0]?.aborted).toBe(true);
  await act(async () => pending.resolve("# Old"));
  expect(probe.document.state).toMatchObject({
    status: "ready",
    skill: { name: "new" },
    body: "# New",
  });
});

it("retains supportingFiles while switching files on the same skill", async () => {
  const skill = local("recall");
  const guide = "skills/core/recall/guide.md";
  const pendingGuide = Promise.withResolvers<string>();
  using probe = setup({
    async listEntries() {
      return { entries: [{ kind: "file", path: guide }], truncated: false };
    },
    async readFile({ relativePath }) {
      const contents = relativePath === guide ? await pendingGuide.promise : "# Recall";
      return { relativePath, contents, byteLength: contents.length, truncated: false };
    },
  });
  await probe.render(skill);
  expect(probe.document.state).toMatchObject({
    status: "ready",
    supportingFiles: [{ relativePath: guide }],
  });
  await act(async () => {
    probe.document.selectFile(guide);
  });
  expect(probe.document.state).toMatchObject({
    status: "loading",
    activeFilePath: guide,
    supportingFiles: [{ relativePath: guide }],
  });
  await act(async () => pendingGuide.resolve("# Guide"));
  expect(probe.document.state).toMatchObject({
    status: "ready",
    activeFilePath: guide,
    body: "# Guide",
    skillFrontmatter: { invoke: "auto" },
  });
});
