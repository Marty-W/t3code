import { ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { parseSkillFrontmatter, utf8ByteLength } from "./skillFrontmatter";
import {
  buildSkillDiscoveryTargets,
  buildSkillsCatalog,
  buildSkillWorkspaceRoots,
  classifySkillOrigin,
  discoverWorkspaceSkills,
  resolveSkillWorkspace,
} from "./skillsCatalog";
import type { SkillWorkspaceIo } from "./skillTypes";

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

it("resolves only paths inside active workspaces, preferring the closest root then the owning project", () => {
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

it("merges provider and workspace copies by precedence without collapsing same-name repo skills", () => {
  const { items, summary } = buildSkillsCatalog({
    projects,
    providers: [
      {
        instanceId: codex,
        enabled: true,
        skills: [
          {
            name: "Recall",
            enabled: false,
            path: "~/.codex/skills/recall",
            description: "Remember",
          },
          { name: "fleet-meta", enabled: true, path: sources + "/fleet-meta" },
          { name: "review", enabled: true, path: agents.workspaceRoot + "/.agents/skills/review" },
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
            enabled: false,
            path: "~/.claude/skills/recall",
            userInvocationOnly: true,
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
    ],
  });
  expect(items.map((item) => item.id)).toEqual([
    "openbot-managed:fleet-meta",
    "core:recall",
    "repo-local:agents:review",
    "repo-local:fleet:review",
  ]);
  expect(items[0]).toMatchObject({ providers: [codex], workspace: { projectId: agents.id } });
  expect(items[1]).toMatchObject({
    providers: [claude, codex],
    enabled: true,
    invoke: "typed",
    description: "Remember",
    rawPath: core + "/recall",
    workspace: { skillMdPath: "skills/core/recall/SKILL.md" },
  });
  expect(summary.byProvider.map((row) => row.providerId)).toEqual([claude, codex]);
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

it("parses quoted and block YAML without changing the Markdown body", () => {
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
});

it("hydrates direct skill directories, ignoring missing roots and absent SKILL.md files", async () => {
  const reads: string[] = [];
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
          { kind: "directory", path: "skills/core/known" },
          { kind: "file", path: "skills/core/README.md" },
        ],
      };
    },
    async readFile({ cwd, relativePath, allowMissing }) {
      reads.push(relativePath);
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
  const skills = await discoverWorkspaceSkills(projects, io, { coveredNames: new Set(["known"]) });
  expect(reads.sort()).toEqual(["skills/core/lib/SKILL.md", "skills/core/recall/SKILL.md"]);
  expect(skills).toMatchObject([
    {
      name: "recall",
      origin: "core",
      frontmatter: { description: "Read history", invoke: "typed" },
    },
    { name: "known", origin: "core" },
  ]);
  const { items } = buildSkillsCatalog({ projects, providers: [], discovered: skills });
  expect(items.find((item) => item.name === "recall")).toMatchObject({
    invoke: "typed",
    enabled: true,
  });
});
