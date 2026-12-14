import { ProjectId, ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import {
  filterSkillFolderDiffFiles,
  pickSkillDiffSource,
  resolveSkillDiffFolder,
} from "./skillDiff.ts";
import { buildSkillsCatalog } from "./skillsCatalog.ts";
import type { SkillCatalogItem, SkillCatalogProvider } from "./skillTypes.ts";
import {
  buildNextSkillToolOverrides,
  extractInvokedThreadSkills,
  filterToolsForProvider,
  findThreadSkillTool,
  formatDrawerSectionQuote,
  formatWholeSkillReference,
  insertDrawerSnippetIntoDraft,
  mergePendingSkillOverrides,
  orderThreadDrawerSkills,
  providerEnforcesSkillOverrides,
  pruneConvergedSkillOverrides,
  resolveSkillForThreadWorkspace,
  resolveThreadSkillName,
} from "./threadSkillsDrawer.ts";

const providerId = ProviderInstanceId.make("my-codex");
const claudeId = ProviderInstanceId.make("claudeAgent");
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

it("groups provider, tool and workspace matches once and excludes other-provider, other-repo and muted skills", () => {
  const workProject = ProjectId.make("work");
  const otherProject = ProjectId.make("other");
  const disabled = skill("disabled", {
    providers: [providerId],
    providerStates: { [providerId]: { enabled: false, invoke: "typed", descBytes: 0 } },
    rawPath: "/Code/hidden",
  });
  const claudeOnly = skill("claude-only", {
    providers: [claudeId],
    providerStates: { [claudeId]: { enabled: true, invoke: "auto", descBytes: 0 } },
  });
  const muted = skill("muted", {
    providers: [providerId],
    providerStates: { [providerId]: { enabled: true, invoke: "auto", descBytes: 0 } },
  });
  const provider = skill("review", { providers: [providerId], description: "Inspect code" });
  const tool = skill("Build");
  const local = skill("test", {
    origin: "repo-local",
    workspace: {
      projectId: workProject,
      cwd: "C:\\Work",
      relativeDir: "skills/checks",
      skillMdPath: "skills/checks/SKILL.md",
    },
  });
  const elsewhere = skill("elsewhere", {
    origin: "repo-local",
    providers: [providerId],
    providerStates: { [providerId]: { enabled: true, invoke: "auto", descBytes: 0 } },
    workspace: {
      projectId: otherProject,
      cwd: "C:\\Other",
      relativeDir: ".agents/skills/elsewhere",
      skillMdPath: ".agents/skills/elsewhere/SKILL.md",
    },
  });
  const other = skill("extra");
  const search = (query: string) =>
    orderThreadDrawerSkills({
      items: [disabled, claudeOnly, muted, provider, other, tool, local, elsewhere],
      providerId,
      projectId: workProject,
      threadCwd: "c:/work/",
      toolSkillNames: new Set(["review", "build"]),
      disabledSkillNames: new Set(["muted"]),
      query,
    });
  expect(search("")).toEqual({
    active: [provider, tool, local],
    other: [disabled, claudeOnly, muted, other, elsewhere],
  });
  expect(search("  CODE ")).toEqual({ active: [provider], other: [disabled] });
  expect(search("build").active).toEqual([tool]);
  expect(search("checks").active).toEqual([local]);
  expect(search("repo-local")).toEqual({ active: [local], other: [elsewhere] });
  expect(
    orderThreadDrawerSkills({ items: [provider], providerId, threadCwd: null, query: "" }).active,
  ).toEqual([provider]);
});

it("offers switches only for drivers that enforce skill overrides", () => {
  for (const driver of ["codex", "claudeAgent", "opencode"]) {
    expect(providerEnforcesSkillOverrides(ProviderDriverKind.make(driver))).toBe(true);
  }
  for (const driver of [
    ProviderDriverKind.make("antigravity"),
    ProviderDriverKind.make("opencode2"),
    ProviderDriverKind.make("other"),
    null,
    undefined,
  ]) {
    expect(providerEnforcesSkillOverrides(driver)).toBe(false);
  }
});

it("resolves prefixed t3-pstack names per active provider for switches, active grouping and composer insertion", () => {
  const providers: SkillCatalogProvider[] = [
    {
      instanceId: claudeId,
      enabled: true,
      skills: [
        {
          name: "t3-pstack:deslop",
          path: "/home/dev/agents/t3-pstack/plugins/pstack/skills/deslop/SKILL.md",
          enabled: true,
        },
      ],
    },
    {
      instanceId: providerId,
      enabled: true,
      skills: [
        {
          name: "deslop",
          path: "/home/dev/agents/t3-pstack/plugins/pstack/skills/deslop/SKILL.md",
          enabled: true,
        },
      ],
    },
  ];
  const { items } = buildSkillsCatalog({ projects: [], providers });
  const deslop = items[0]!;
  const allTools = [
    { name: "t3-pstack:deslop", providers: [claudeId], settingsEnabled: true, enabled: true },
    { name: "deslop", providers: [providerId], settingsEnabled: true, enabled: true },
  ];

  const claudeTools = filterToolsForProvider(allTools, claudeId);
  const claudeTool = findThreadSkillTool(deslop, claudeId, claudeTools);
  expect(claudeTool?.name).toBe("t3-pstack:deslop");
  expect(resolveThreadSkillName(deslop, claudeId, claudeTool)).toBe("t3-pstack:deslop");
  expect(
    formatWholeSkillReference(deslop, resolveThreadSkillName(deslop, claudeId, claudeTool)),
  ).toBe("$t3-pstack:deslop ");

  const codexTools = filterToolsForProvider(allTools, providerId);
  const codexTool = findThreadSkillTool(deslop, providerId, codexTools);
  expect(codexTool?.name).toBe("deslop");
  expect(
    formatWholeSkillReference(deslop, resolveThreadSkillName(deslop, providerId, codexTool)),
  ).toBe("$deslop ");

  const claudeOnlySkill = skill("poteto-mode", { origin: "t3-pstack" });
  expect(
    orderThreadDrawerSkills({
      items: [claudeOnlySkill],
      providerId: claudeId,
      threadCwd: null,
      toolSkillNames: new Set(["t3-pstack:poteto-mode"]),
      query: "",
    }).active,
  ).toEqual([claudeOnlySkill]);
});

it("resolves worktree skill documents when a thread runs in a worktree", () => {
  const projectId = ProjectId.make("repo");
  const baseSkill = skill("report", {
    origin: "repo-local",
    rawPath: "/repo/.agents/skills/report/SKILL.md",
    workspace: {
      projectId,
      cwd: "/repo",
      relativeDir: ".agents/skills/report",
      skillMdPath: ".agents/skills/report/SKILL.md",
    },
    providers: [providerId],
  });
  const providers: SkillCatalogProvider[] = [
    {
      instanceId: providerId,
      enabled: true,
      skills: [],
      workspaceSnapshots: [
        {
          cwd: "/worktree",
          skills: [
            {
              name: "report",
              path: "/worktree/.agents/skills/report/SKILL.md",
              enabled: true,
            },
          ],
        },
      ],
    },
  ];
  const resolved = resolveSkillForThreadWorkspace({
    skill: baseSkill,
    providers,
    providerId,
    projectId,
    threadCwd: "/worktree",
  });
  expect(resolved.workspace?.cwd).toBe("/worktree");
  expect(resolved.workspace?.skillMdPath).toBe(".agents/skills/report/SKILL.md");
  expect(resolved.rawPath).toBe("/worktree/.agents/skills/report/SKILL.md");
});

it("mutes or enables skills, preserves consecutive pending toggles and prunes converged server updates", () => {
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

  const afterAlpha = { alpha: { skillName: "alpha", value: false } };
  const mergedForBeta = mergePendingSkillOverrides(undefined, afterAlpha);
  const betaWrite = buildNextSkillToolOverrides({
    current: mergedForBeta,
    skillName: "beta",
    nextEnabled: false,
    settingsEnabled: true,
  });
  expect(betaWrite).toEqual({ skills: { alpha: false, beta: false } });

  const bothPending = { ...afterAlpha, beta: { skillName: "beta", value: false } };
  const afterFirstPush = pruneConvergedSkillOverrides({ skills: { alpha: false } }, bothPending);
  expect(afterFirstPush).toEqual({ beta: { skillName: "beta", value: false } });
  expect(mergePendingSkillOverrides({ skills: { alpha: false } }, afterFirstPush)).toEqual({
    skills: { alpha: false, beta: false },
  });
  expect(
    pruneConvergedSkillOverrides({ skills: { alpha: false, beta: false } }, afterFirstPush),
  ).toEqual({});
});

it("appends a skill inline but starts a quoted rule in a new paragraph", () => {
  const item = { name: " review " };
  const reference = formatWholeSkillReference(item);
  expect(reference).toBe("$review ");
  expect(insertDrawerSnippetIntoDraft("", reference)).toBe("$review ");
  expect(insertDrawerSnippetIntoDraft("Please", reference)).toBe("Please $review ");
  expect(insertDrawerSnippetIntoDraft("Please\n", reference)).toBe("Please\n$review ");
  const quote = formatDrawerSectionQuote({
    skill: item,
    filePath: "SKILL.md",
    heading: "Tests",
    body: "  Run tests.\n\nReport failures.  ",
  });
  expect(quote).toBe(
    "In `review` (`SKILL.md`, ## Tests):\n> Run tests.\n>\n> Report failures.\n\n",
  );
  expect(insertDrawerSnippetIntoDraft("Draft   ", quote)).toBe(`Draft\n\n${quote}`);
});

it("matches skill diffs across repo subdirectories and renames out of the skill folder", () => {
  const sibling = { path: "skills/foo-bar/SKILL.md", previousPath: null };
  const file = { path: ".\\skills\\foo\\SKILL.md", previousPath: null };
  const renamedOut = { path: "docs/guide.md", previousPath: "skills/foo/guide.md" };
  const directory = { path: "skills/foo", previousPath: null };
  const working = { kind: "working-tree", files: [sibling, file, renamedOut] } as const;
  const branch = { kind: "branch-range", files: [directory] } as const;
  expect(filterSkillFolderDiffFiles(working.files, "")).toEqual([sibling, file, renamedOut]);
  expect(pickSkillDiffSource([branch, working], "./skills/foo/")).toEqual({
    source: working,
    files: [file, renamedOut],
  });
  expect(pickSkillDiffSource([{ ...working, files: [sibling] }, branch], "skills/foo")).toEqual({
    source: branch,
    files: [directory],
  });
  expect(pickSkillDiffSource([working, branch], "skills/bar")).toBeNull();

  const nestedDir = resolveSkillDiffFolder({
    cwd: "/repo/openbot/agents/bot1/skill-sources",
    relativeDir: "demo",
    repoRootPath: "/repo",
  });
  expect(nestedDir).toBe("openbot/agents/bot1/skill-sources/demo");
  expect(
    filterSkillFolderDiffFiles(
      [{ path: "openbot/agents/bot1/skill-sources/demo/SKILL.md", previousPath: null }],
      nestedDir,
    ),
  ).toHaveLength(1);
});

it("extracts only skills actually invoked or read in thread turn items", () => {
  const invoked = extractInvokedThreadSkills([
    {
      type: "dynamic_tool",
      toolName: "Skill",
      input: { skill: "t3-pstack:poteto-mode" },
    } as never,
    {
      type: "dynamic_tool",
      toolName: "Read",
      input: { Path: "/home/dev/repo/.agents/skills/verify-mobile/SKILL.md" },
    } as never,
    {
      type: "dynamic_tool",
      toolName: "t3-code.delegate_task",
      input: { task: "mention /skills/agent-desktop/SKILL.md in prompt" },
    } as never,
    {
      type: "command_execution",
      input: "cat ~/agents/t3-pstack/plugins/pstack/skills/architect/SKILL.md",
    } as never,
    {
      type: "user_message",
      text: "/grilling please also use **$deslop**, $verify-mobile… and 请用，$architect。",
    } as never,
  ]);
  expect([...invoked.names].sort()).toEqual([
    "architect",
    "deslop",
    "grilling",
    "poteto-mode",
    "t3-pstack:poteto-mode",
    "verify-mobile",
  ]);
  expect(invoked.names.has("agent-desktop")).toBe(false);

  const poteto = skill("poteto-mode", { origin: "t3-pstack", providers: [claudeId] });
  const unused = skill("agent-desktop", { origin: "core", providers: [claudeId] });
  const grouped = orderThreadDrawerSkills({
    items: [unused, poteto],
    providerId: claudeId,
    threadCwd: "/home/dev/repo",
    invokedSkills: invoked,
    query: "",
  });
  expect(grouped).toEqual({ active: [poteto], other: [unused] });
});
