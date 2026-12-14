import { ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { parseSkillFrontmatter, utf8ByteLength } from "./skillFrontmatter.ts";
import {
  buildSkillDiscoveryTargets,
  buildSkillsCatalog,
  buildSkillWorkspaceRoots,
  classifySkillOrigin,
  discoverWorkspaceSkills,
  resolveSkillWorkspace,
} from "./skillsCatalog.ts";
import type { SkillWorkspaceIo } from "./skillTypes.ts";

const agents = {
  id: ProjectId.make("agents"),
  title: "Agents",
  workspaceRoot: "/home/martin/agents",
};
const sources = "/home/martin/OpenBot/Agents/Dr. Eggbot/skill-sources";
const fleet = {
  id: ProjectId.make("fleet"),
  title: "OpenBot Fleet",
  workspaceRoot: "/home/martin/OpenBot",
  trackedFolders: [
    { name: "agents", path: agents.workspaceRoot + "/" },
    { name: "Eggbot", path: sources },
  ],
};
const projects = [fleet, agents];
const roots = buildSkillWorkspaceRoots(projects);
const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");
const core = "/home/martin/agents/skills/core";
const pstack = "/home/martin/agents/t3-pstack/plugins/pstack/skills";
const openbot = "/home/martin/agents/skills/openbot";

it("resolves active workspaces and worktrees, preferring the closest root then owning project", () => {
  expect(resolveSkillWorkspace(core + "/recall/SKILL.md", roots)).toEqual({
    projectId: agents.id,
    cwd: agents.workspaceRoot,
    relativeDir: "skills/core/recall",
    skillMdPath: "skills/core/recall/SKILL.md",
  });
  expect(resolveSkillWorkspace(sources + "/fleet-meta/", roots)).toEqual({
    projectId: fleet.id,
    cwd: sources,
    relativeDir: "fleet-meta",
    skillMdPath: "fleet-meta/SKILL.md",
  });
  expect(resolveSkillWorkspace("/home/martin/agents-extra/recall", roots)).toBeNull();
  expect(resolveSkillWorkspace("/usr/share/system/SKILL.md", roots)).toBeNull();
  const worktreeCwd = "/home/martin/.t3/worktrees/agents/feat-1";
  const withWorktrees = buildSkillWorkspaceRoots(projects, [
    { projectId: agents.id, cwd: worktreeCwd },
  ]);
  expect(
    resolveSkillWorkspace(worktreeCwd + "/.claude/skills/verify-mobile/SKILL.md", withWorktrees),
  ).toEqual({
    projectId: agents.id,
    cwd: worktreeCwd,
    relativeDir: ".claude/skills/verify-mobile",
    skillMdPath: ".claude/skills/verify-mobile/SKILL.md",
  });
  const windows = buildSkillWorkspaceRoots([{ ...agents, workspaceRoot: "C:\\Work\\agents\\" }]);
  expect(
    resolveSkillWorkspace("c:/Work/agents/skills/core/recall\\SKILL.md", windows),
  ).toMatchObject({ projectId: agents.id, skillMdPath: "skills/core/recall/SKILL.md" });
  const inactive = [
    { ...agents, isScratch: true },
    { ...fleet, archivedAt: "2026-01-01T00:00:00Z" },
  ];
  expect(buildSkillWorkspaceRoots(inactive)).toEqual([]);
  expect(buildSkillDiscoveryTargets(inactive)).toEqual([]);
});

it("recognizes workspace and provider paths even before project registration", () => {
  for (const [path, origin] of [
    [core + "/recall", "core"],
    [openbot + "/fleet-meta", "openbot-managed"],
    [pstack + "/recall/SKILL.md", "t3-pstack"],
    [sources + "/local", "openbot-local"],
    ["/home/martin/OpenBot/Agents/Egg/.agents/skills/foo", "openbot-local"],
    ["/work/repo/.claude/skills/foo", "repo-local"],
    ["~/.claude/skills/foo", "external"],
    ["/usr/share/skills/system", "external"],
  ] as const) {
    expect(classifySkillOrigin(path, null, [])).toBe(origin);
    expect(classifySkillOrigin(path, resolveSkillWorkspace(path, roots), projects)).toBe(origin);
  }
  expect(
    buildSkillDiscoveryTargets([...projects, agents]).map(({ cwd, directoryPath, origin }) => [
      cwd,
      directoryPath,
      origin,
    ]),
  ).toEqual(
    expect.arrayContaining([
      [agents.workspaceRoot, "skills/core", "core"],
      [agents.workspaceRoot, "skills/openbot", "openbot-managed"],
      [agents.workspaceRoot, "t3-pstack/plugins/pstack/skills", "t3-pstack"],
      [sources, "", "openbot-local"],
      [fleet.workspaceRoot, ".agents/skills", "repo-local"],
      [fleet.workspaceRoot, ".claude/skills", "repo-local"],
    ]),
  );
  expect(buildSkillDiscoveryTargets([...projects, agents])).toHaveLength(8);
});

it("merges provider, Claude plugin-prefixed, and workspace copies by precedence without collapsing same-name repo skills", () => {
  const { items, summary } = buildSkillsCatalog({
    projects,
    providers: [
      {
        instanceId: codex,
        enabled: true,
        skills: [
          {
            name: "Recall",
            enabled: true,
            path: "~/.codex/skills/recall",
            description: "Remember",
          },
          { name: "fleet-meta", enabled: true, path: sources + "/fleet-meta" },
          { name: "review", enabled: true, path: agents.workspaceRoot + "/.agents/skills/review" },
          {
            name: "deslop",
            enabled: true,
            path: pstack + "/deslop/SKILL.md",
            description: "Clean up",
          },
        ],
        workspaceSnapshots: [
          {
            skills: [
              {
                name: "review",
                enabled: true,
                path: fleet.workspaceRoot + "/.claude/skills/review",
              },
              { name: "recall", enabled: false, path: pstack + "/recall" },
            ],
          },
        ],
      },
      {
        instanceId: claude,
        enabled: true,
        skills: [
          {
            name: " recall ",
            enabled: true,
            path: "~/.claude/skills/recall",
            userInvocationOnly: true,
          },
          {
            name: "t3-pstack:deslop",
            enabled: true,
            path: pstack + "/deslop/SKILL.md",
            description: "Clean up",
          },
        ],
      },
      {
        instanceId: ProviderInstanceId.make("off"),
        enabled: false,
        skills: [{ name: "hidden", enabled: true, path: "/hidden" }],
      },
    ],
    discovered: [
      {
        name: "recall",
        origin: "core",
        workspace: resolveSkillWorkspace(core + "/recall", roots)!,
        rawPath: core + "/recall",
      },
      {
        name: "fleet-meta",
        origin: "openbot-managed",
        workspace: resolveSkillWorkspace(openbot + "/fleet-meta", roots)!,
        rawPath: openbot + "/fleet-meta",
      },
      {
        name: "deslop",
        origin: "t3-pstack",
        workspace: resolveSkillWorkspace(pstack + "/deslop/SKILL.md", roots)!,
        rawPath: pstack + "/deslop/SKILL.md",
      },
    ],
  });
  expect(items.map((item) => item.id)).toEqual([
    "t3-pstack:deslop",
    "openbot-managed:fleet-meta",
    "core:recall",
    "repo-local:agents:review",
    "repo-local:fleet:review",
  ]);
  expect(items[0]).toMatchObject({
    name: "deslop",
    providers: [claude, codex],
    descBytes: 8,
    workspace: { skillMdPath: "t3-pstack/plugins/pstack/skills/deslop/SKILL.md" },
  });
  expect(items[1]).toMatchObject({ providers: [codex], workspace: { projectId: agents.id } });
  expect(items[2]).toMatchObject({
    providers: [claude, codex],
    enabled: true,
    invoke: "auto",
    description: "Remember",
    rawPath: core + "/recall",
    workspace: { skillMdPath: "skills/core/recall/SKILL.md" },
  });
  expect(summary.totalAutoDescBytes).toBe(16);
  expect(summary.byProvider).toEqual([
    { providerId: claude, skillCount: 2, autoSkillCount: 1, typedSkillCount: 1, autoDescBytes: 8 },
    { providerId: codex, skillCount: 5, autoSkillCount: 5, typedSkillCount: 0, autoDescBytes: 16 },
  ]);
});

it("keeps per-provider enabled, invoke, and description bytes isolated and respects disabled skills even when discovered on disk", () => {
  const { items, summary } = buildSkillsCatalog({
    projects,
    providers: [
      {
        instanceId: claude,
        enabled: true,
        skills: [
          { name: "shared", path: core + "/shared", enabled: false, description: "ignored" },
          {
            name: "split",
            path: core + "/split",
            enabled: true,
            userInvocationOnly: true,
            description: "hey",
          },
          { name: "custom", path: core + "/custom", enabled: true, description: "hello" },
          {
            name: "disabled-both",
            path: core + "/disabled-both",
            enabled: false,
            description: "dead",
          },
        ],
      },
      {
        instanceId: codex,
        enabled: true,
        skills: [
          { name: "shared", path: core + "/shared", enabled: true, description: "hey" },
          { name: "split", path: core + "/split", enabled: true, description: "hey" },
          { name: "custom", path: core + "/custom", enabled: true, description: "hey" },
          {
            name: "disabled-both",
            path: core + "/disabled-both",
            enabled: false,
            description: "dead",
          },
        ],
      },
    ],
    discovered: [
      {
        name: "disabled-both",
        origin: "core",
        workspace: resolveSkillWorkspace(core + "/disabled-both", roots)!,
        rawPath: core + "/disabled-both",
        frontmatter: parseSkillFrontmatter("---\ndescription: dead\n---\n"),
      },
    ],
  });
  expect(items.find((item) => item.name === "disabled-both")).toMatchObject({ enabled: false });
  expect(summary.byProvider).toEqual([
    { providerId: claude, skillCount: 4, autoSkillCount: 1, typedSkillCount: 1, autoDescBytes: 5 },
    { providerId: codex, skillCount: 4, autoSkillCount: 3, typedSkillCount: 0, autoDescBytes: 9 },
  ]);
});

it("counts enabled automatic UTF-8 bytes once globally and once for each providing instance", () => {
  const shared = { name: "print", path: core + "/print", enabled: true, description: "aé🚀" };
  const { items, summary } = buildSkillsCatalog({
    projects,
    providers: [
      {
        instanceId: codex,
        enabled: true,
        skills: [
          shared,
          {
            name: "draft",
            path: pstack + "/draft",
            enabled: true,
            userInvocationOnly: true,
            description: "typed",
          },
          { name: "off", path: "/usr/off", enabled: false, description: "off" },
        ],
      },
      {
        instanceId: claude,
        enabled: true,
        skills: [shared, { name: "extra", path: "/usr/extra", enabled: true, description: "猫" }],
      },
    ],
  });
  expect(utf8ByteLength("aé🚀猫")).toBe(10);
  expect(items.find((item) => item.name === "extra")).toMatchObject({
    workspace: null,
    origin: "external",
  });
  expect(summary.totalAutoDescBytes).toBe(10);
  expect(summary.byProvider).toEqual([
    { providerId: claude, skillCount: 2, autoSkillCount: 2, typedSkillCount: 0, autoDescBytes: 10 },
    { providerId: codex, skillCount: 3, autoSkillCount: 1, typedSkillCount: 1, autoDescBytes: 7 },
  ]);
  expect(summary.byOrigin.map(({ origin, autoDescBytes }) => [origin, autoDescBytes])).toEqual([
    ["core", 7],
    ["openbot-managed", 0],
    ["t3-pstack", 0],
    ["openbot-local", 0],
    ["repo-local", 0],
    ["external", 3],
  ]);
});

it("parses quoted, block, unquoted-colon, string-boolean, and empty YAML fields without changing the Markdown body", () => {
  const markdown = [
    "---",
    "name: 'it''s me'",
    'description: "Say \\"hé\\"  now"',
    "disable-model-invocation: true",
    "user-invocable: false",
    "---",
    "# Hello",
    "World",
  ].join("\r\n");
  expect(parseSkillFrontmatter(markdown)).toEqual({
    name: "it's me",
    description: 'Say "hé" now',
    invoke: "typed",
    userInvocable: false,
    descBytes: 13,
    body: "# Hello\r\nWorld",
  });
  for (const style of [">", ">-", "|", "|-"]) {
    expect(
      parseSkillFrontmatter("---\ndescription: " + style + "\n  Two\n  lines\n---\nbody"),
    ).toMatchObject({ description: "Two lines", descBytes: 9, invoke: "auto", body: "body" });
  }
  expect(
    parseSkillFrontmatter(
      "---\nname: stavbyvedouci-vlcice\ndescription: Run RD Vlčice oversight: track critical path\n---\n# Body",
    ),
  ).toMatchObject({
    name: "stavbyvedouci-vlcice",
    description: "Run RD Vlčice oversight: track critical path",
    descBytes: 45,
    invoke: "auto",
  });
  expect(
    parseSkillFrontmatter(
      '---\nname: kane-cli\ndescription: Manage tasks\nuser-invocable: no\ndisable-model-invocation: "true"\n---\n# Body',
    ),
  ).toMatchObject({
    name: "kane-cli",
    description: "Manage tasks",
    invoke: "typed",
    userInvocable: false,
    descBytes: 12,
  });
  expect(
    parseSkillFrontmatter(
      "---\nname: helper\ndescription: Valid desc\ndisable-model-invocation:\n---\n# Body",
    ),
  ).toMatchObject({
    name: "helper",
    description: "Valid desc",
    invoke: "auto",
    descBytes: 10,
  });
});

it("verifies SKILL.md for every discovered folder so empty folders never hijack real skills and typed frontmatter always applies", async () => {
  const io: SkillWorkspaceIo = {
    async listEntries({ cwd, directoryPath }) {
      if (cwd !== agents.workspaceRoot || directoryPath !== "skills/core")
        throw new Error("not found");
      return {
        truncated: false,
        entries: [
          { kind: "directory", path: "skills/core/recall" },
          { kind: "directory", path: "skills/core/recall/nested" },
          { kind: "directory", path: "skills/core/lib" },
          { kind: "file", path: "skills/core/README.md" },
        ],
      };
    },
    async readFile({ cwd, relativePath, allowMissing }) {
      const contents =
        "---\ndescription: Read history\ndisable-model-invocation: true\n---\n# Rules";
      return {
        relativePath,
        exists:
          cwd === agents.workspaceRoot &&
          allowMissing &&
          relativePath === "skills/core/recall/SKILL.md",
        contents,
        byteLength: contents.length,
        truncated: false,
      };
    },
  };
  const skills = await discoverWorkspaceSkills(projects, io);
  expect(skills).toMatchObject([
    {
      name: "recall",
      origin: "core",
      frontmatter: { description: "Read history", invoke: "typed" },
    },
  ]);
  const { items, summary } = buildSkillsCatalog({
    projects,
    providers: [
      {
        instanceId: codex,
        enabled: true,
        skills: [
          {
            name: "recall",
            enabled: true,
            path: core + "/recall/SKILL.md",
            description: "Read history",
          },
          {
            name: "lib",
            enabled: true,
            path: "/usr/share/skills/lib/SKILL.md",
            description: "External",
          },
        ],
      },
    ],
    discovered: skills,
  });
  expect(items.find((item) => item.name === "recall")).toMatchObject({
    invoke: "typed",
    enabled: true,
  });
  expect(items.find((item) => item.name === "lib")).toMatchObject({
    origin: "external",
    workspace: null,
  });
  expect(summary.totalAutoDescBytes).toBe(8);
  expect(summary.byProvider).toEqual([
    { providerId: codex, skillCount: 2, autoSkillCount: 1, typedSkillCount: 1, autoDescBytes: 8 },
  ]);
});
