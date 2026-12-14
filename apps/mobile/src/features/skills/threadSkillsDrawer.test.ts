import { ProjectId, ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { filterSkillFolderDiffFiles, pickSkillDiffSource } from "./skillDiff";
import type { SkillCatalogItem } from "./skillTypes";
import {
  buildNextSkillToolOverrides,
  formatDrawerSectionQuote,
  formatWholeSkillReference,
  insertDrawerSnippetIntoDraft,
  orderThreadDrawerSkills,
  providerEnforcesSkillOverrides,
} from "./threadSkillsDrawer";

const providerId = ProviderInstanceId.make("my-codex");
function skill(name: string, fields: Partial<SkillCatalogItem> = {}): SkillCatalogItem {
  return {
    name,
    id: name,
    origin: "external",
    rawPath: "",
    workspace: null,
    providers: [],
    description: "",
    invoke: "typed",
    enabled: true,
    descBytes: 0,
    ...fields,
  };
}

it("groups provider, tool and workspace matches once and searches both groups", () => {
  const disabled = skill("disabled", {
    providers: [providerId],
    providerStates: { [providerId]: { enabled: false, invoke: "typed", descBytes: 0 } },
    rawPath: "/Code/hidden",
  });
  const provider = skill("review", { providers: [providerId], description: "Inspect code" });
  const tool = skill("Build");
  const local = skill("test", {
    origin: "repo-local",
    workspace: {
      projectId: ProjectId.make("work"),
      cwd: "C:\\Work",
      relativeDir: "skills/checks",
      skillMdPath: "skills/checks/SKILL.md",
    },
  });
  const other = skill("extra");
  const search = (query: string) =>
    orderThreadDrawerSkills({
      items: [disabled, provider, other, tool, local],
      providerId,
      threadCwd: "c:/work/",
      toolSkillNames: new Set(["review", "build"]),
      query,
    });
  expect(search("")).toEqual({ active: [provider, tool, local], other: [disabled, other] });
  expect(search("  CODE ")).toEqual({ active: [provider], other: [disabled] });
  expect(search("build").active).toEqual([tool]);
  expect(search("checks").active).toEqual([local]);
  expect(search("repo-local").active).toEqual([local]);
  expect(
    orderThreadDrawerSkills({ items: [provider], providerId, threadCwd: null, query: "" }).active,
  ).toEqual([provider]);
});

it("offers switches only for drivers that enforce skill overrides", () => {
  for (const driver of ["codex", "claudeAgent", "opencode2"]) {
    expect(providerEnforcesSkillOverrides(ProviderDriverKind.make(driver))).toBe(true);
  }
  for (const driver of [
    ProviderDriverKind.make("antigravity"),
    ProviderDriverKind.make("other"),
    null,
    undefined,
  ]) {
    expect(providerEnforcesSkillOverrides(driver)).toBe(false);
  }
});

it("mutes or enables one skill and restores inheritance without changing other tools", () => {
  const current = { mcpServers: { git: false }, skills: { other: true, Review: true } };
  const muted = buildNextSkillToolOverrides({
    current,
    skillName: "review",
    nextEnabled: false,
    settingsEnabled: true,
  });
  expect(muted).toEqual({ mcpServers: { git: false }, skills: { other: true, review: false } });
  expect(
    buildNextSkillToolOverrides({
      current: muted,
      skillName: "REVIEW",
      nextEnabled: true,
      settingsEnabled: true,
    }),
  ).toEqual({ mcpServers: { git: false }, skills: { other: true } });
  expect(
    buildNextSkillToolOverrides({
      current: undefined,
      skillName: "build",
      nextEnabled: true,
      settingsEnabled: false,
    }),
  ).toEqual({ skills: { build: true } });
});

it("appends a skill inline but starts a quoted rule in a new paragraph", () => {
  const skill = { name: " review " };
  const reference = formatWholeSkillReference(skill);
  expect(reference).toBe("$review ");
  expect(insertDrawerSnippetIntoDraft("", reference)).toBe("$review ");
  expect(insertDrawerSnippetIntoDraft("Please", reference)).toBe("Please $review ");
  expect(insertDrawerSnippetIntoDraft("Please\n", reference)).toBe("Please\n$review ");
  const quote = formatDrawerSectionQuote({
    skill,
    filePath: "SKILL.md",
    heading: "Tests",
    body: "  Run tests.\n\nReport failures.  ",
  });
  expect(quote).toBe(
    "In `review` (`SKILL.md`, ## Tests):\n> Run tests.\n>\n> Report failures.\n\n",
  );
  expect(insertDrawerSnippetIntoDraft("Draft   ", quote)).toBe(`Draft\n\n${quote}`);
});

it("limits changes to the skill folder before choosing the working tree or branch", () => {
  const sibling = { path: "skills/foo-bar/SKILL.md" };
  const file = { path: ".\\skills\\foo\\SKILL.md" };
  const directory = { path: "skills/foo" };
  const working = { kind: "working-tree", files: [sibling, file] } as const;
  const branch = { kind: "branch-range", files: [directory] } as const;
  expect(filterSkillFolderDiffFiles(working.files, "")).toEqual([sibling, file]);
  expect(pickSkillDiffSource([branch, working], "./skills/foo/")).toEqual({
    source: working,
    files: [file],
  });
  expect(pickSkillDiffSource([{ ...working, files: [sibling] }, branch], "skills/foo")).toEqual({
    source: branch,
    files: [directory],
  });
  expect(pickSkillDiffSource([working, branch], "skills/bar")).toBeNull();
});
