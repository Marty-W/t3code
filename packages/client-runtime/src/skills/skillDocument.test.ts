import { ProjectId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { loadSkillDocument } from "./skillDocument.ts";
import type { SkillCatalogItem, SkillWorkspaceIo } from "./skillTypes.ts";

const workspace = {
  projectId: ProjectId.make("agents"),
  cwd: "/agents",
  relativeDir: "skills/tool",
  skillMdPath: "skills/tool/SKILL.md",
};
const skill: SkillCatalogItem = {
  id: "core:tool",
  name: "tool",
  origin: "core",
  workspace,
  rawPath: "/agents/skills/tool",
  description: "",
  descBytes: 0,
  enabled: true,
  providers: [],
  invoke: "auto",
};
const feature = "skills/tool/playbooks/feature.md";
const deepRef = "skills/tool/references/example/README.md";
const supportingFiles = [
  { name: "extra.MDX", relativePath: "skills/tool/extra.MDX", skillRelativePath: "extra.MDX" },
  { name: "feature.md", relativePath: feature, skillRelativePath: "playbooks/feature.md" },
  {
    name: "README.md",
    relativePath: deepRef,
    skillRelativePath: "references/example/README.md",
  },
  {
    name: "tips.markdown",
    relativePath: "skills/tool/tips.markdown",
    skillRelativePath: "tips.markdown",
  },
];
const supportingText = "---\nname: leave intact\n---\n# Feature";
const io: SkillWorkspaceIo = {
  async listEntries({ directoryPath }) {
    if (directoryPath === "skills/tool/playbooks") {
      return { truncated: false, entries: [{ kind: "file", path: feature }] };
    }
    if (directoryPath === "skills/tool/references") {
      return {
        truncated: false,
        entries: [{ kind: "directory", path: "skills/tool/references/example" }],
      };
    }
    if (directoryPath === "skills/tool/references/example") {
      return { truncated: false, entries: [{ kind: "file", path: deepRef }] };
    }
    if (directoryPath !== workspace.relativeDir) throw new Error("unreadable directory");
    return {
      truncated: false,
      entries: [
        { kind: "file", path: workspace.skillMdPath },
        { kind: "file", path: "skills/tool/tips.markdown" },
        { kind: "file", path: "skills/tool/extra.MDX" },
        { kind: "file", path: "skills/tool/icon.png" },
        { kind: "directory", path: "skills/tool/playbooks" },
        { kind: "directory", path: "skills/tool/references" },
        { kind: "directory", path: "skills/tool/private" },
      ],
    };
  },
  async readFile({ cwd, relativePath, allowMissing }) {
    if (cwd !== workspace.cwd || allowMissing !== false || relativePath.endsWith("missing.md"))
      throw new Error("unavailable");
    const contents = relativePath === feature ? supportingText : "---\nname: tool\n---\n# Main";
    return { relativePath, contents, byteLength: contents.length, truncated: false };
  },
};

it("lists nested Markdown recursively and strips frontmatter only from the primary skill", async () => {
  expect(await loadSkillDocument({ skill }, io)).toMatchObject({
    status: "ready",
    activeFilePath: workspace.skillMdPath,
    frontmatter: { name: "tool" },
    body: "# Main",
    supportingFiles,
  });
  expect(await loadSkillDocument({ skill, filePath: feature }, io)).toMatchObject({
    status: "ready",
    activeFilePath: feature,
    frontmatter: { name: null },
    body: supportingText,
    supportingFiles,
  });
});

it("keeps the file picker usable after a failed read", async () => {
  const filePath = "skills/tool/missing.md";
  expect(await loadSkillDocument({ skill, filePath }, io)).toEqual({
    status: "error",
    skill,
    activeFilePath: filePath,
    message: "unavailable",
    supportingFiles,
  });
});

it("never asks the server for paths outside known workspaces", async () => {
  const external = { ...skill, workspace: null, origin: "external", rawPath: "/usr/tool" } as const;
  let calls = 0;
  async function unexpected(): Promise<never> {
    calls++;
    throw new Error("external path");
  }
  expect(
    await loadSkillDocument({ skill: external }, { listEntries: unexpected, readFile: unexpected }),
  ).toEqual({ status: "metadata-only", skill: external, reason: "outside-known-workspaces" });
  expect(calls).toBe(0);
});
