import { ProjectId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import {
  buildSkillCopyQuote,
  buildSkillTestDraft,
  buildSkillTestPrompt,
  buildSkillThreadQuote,
  normalizeSkillCitedText,
  pickSkillEditProject,
} from "./skillCitation.ts";
import { resolveSkillChipTarget, resolveSkillMarkdownLink } from "./skillLinks.ts";
import { skillChipParams } from "./skillParams.ts";
import type { SkillCatalogItem } from "./skillTypes.ts";

const repo = { id: ProjectId.make("app"), title: "App", workspaceRoot: "/app" };
const agents = { id: ProjectId.make("agents"), title: "Agents", workspaceRoot: "/agents" };
const other = { id: ProjectId.make("other"), title: "Other", workspaceRoot: "/other" };

function local(name: string) {
  const relativeDir = `skills/${name}`;
  return {
    id: `local:${name}`,
    name,
    origin: "core",
    rawPath: `/installed/${name}/SKILL.md`,
    workspace: {
      projectId: repo.id,
      cwd: repo.workspaceRoot,
      relativeDir,
      skillMdPath: `${relativeDir}/SKILL.md`,
    },
    description: "",
    descBytes: 0,
    providers: [],
    enabled: true,
    invoke: "auto",
  } satisfies SkillCatalogItem;
}

const skill = local("recall");
const sibling = local("other-skill");
const catalogItems = [skill, sibling];
const supportingFiles = ["references/guide.md", "references/notes.md", "deep/draft one.md"].map(
  (skillRelativePath) => ({
    name: skillRelativePath.split("/").at(-1)!,
    relativePath: `${skill.workspace.relativeDir}/${skillRelativePath}`,
    skillRelativePath,
  }),
);

function link(href: string, activeFilePath = skill.workspace.skillMdPath) {
  return resolveSkillMarkdownLink({ href, activeFilePath, skill, supportingFiles, catalogItems });
}

it("follows supporting files from the active document and returns to SKILL.md", () => {
  const guide = "skills/recall/references/guide.md";
  expect(link("references/guide.md?view=1#intro")).toEqual({
    kind: "supporting-file",
    relativePath: guide,
  });
  expect(link("./notes.md", guide)).toEqual({
    kind: "supporting-file",
    relativePath: "skills/recall/references/notes.md",
  });
  expect(link("../deep/draft%20one.md#heading", guide)).toEqual({
    kind: "supporting-file",
    relativePath: "skills/recall/deep/draft one.md",
  });
  expect(link("../SKILL.md", guide)).toEqual({
    kind: "supporting-file",
    relativePath: skill.workspace.skillMdPath,
  });
  expect(link("../skill.md", guide)).toEqual({
    kind: "supporting-file",
    relativePath: skill.workspace.skillMdPath,
  });
  expect(link(guide)).toEqual({ kind: "supporting-file", relativePath: guide });
});

it("handles directory links, deepest sibling dirs, case-insensitive skill.md, and Windows paths", () => {
  expect(link("../other-skill/")).toEqual({ kind: "skill", skill: sibling });
  expect(link("../other-skill/skill.md")).toEqual({ kind: "skill", skill: sibling });
  const rootSkill: SkillCatalogItem = {
    id: "core:alpha",
    name: "alpha",
    origin: "core",
    rawPath: "/openbot/skill-sources/SKILL.md",
    workspace: {
      projectId: repo.id,
      cwd: "/openbot/skill-sources",
      relativeDir: "",
      skillMdPath: "SKILL.md",
    },
    description: "",
    descBytes: 0,
    providers: [],
    enabled: true,
    invoke: "auto",
  };
  const beta: SkillCatalogItem = {
    ...rootSkill,
    id: "core:beta",
    name: "beta",
    rawPath: "/openbot/skill-sources/beta/SKILL.md",
    workspace: {
      projectId: repo.id,
      cwd: "/openbot/skill-sources",
      relativeDir: "beta",
      skillMdPath: "beta/SKILL.md",
    },
  };
  const gamma: SkillCatalogItem = {
    ...rootSkill,
    id: "core:gamma",
    name: "gamma",
    rawPath: "/openbot/skill-sources/gamma/SKILL.md",
    workspace: {
      projectId: repo.id,
      cwd: "/openbot/skill-sources",
      relativeDir: "gamma",
      skillMdPath: "gamma/SKILL.md",
    },
  };
  expect(
    resolveSkillMarkdownLink({
      href: "../beta/references/doc.md",
      skill: gamma,
      activeFilePath: gamma.workspace!.skillMdPath,
      supportingFiles: [],
      catalogItems: [rootSkill, beta, gamma],
    }),
  ).toEqual({ kind: "skill", skill: beta, initialFile: "beta/references/doc.md" });
  expect(
    resolveSkillMarkdownLink({
      href: "../README.md",
      skill: gamma,
      activeFilePath: gamma.workspace!.skillMdPath,
      supportingFiles: [],
      catalogItems: [rootSkill, beta, gamma],
    }),
  ).toEqual({ kind: "unhandled" });

  const winSkill: SkillCatalogItem = {
    id: "repo-local:b:deploy",
    name: "deploy",
    origin: "repo-local",
    rawPath: "C:\\Work\\repo-b\\.agents\\skills\\deploy\\SKILL.md",
    workspace: {
      projectId: other.id,
      cwd: "C:\\Work\\repo-b",
      relativeDir: ".agents/skills/deploy",
      skillMdPath: ".agents/skills/deploy/SKILL.md",
    },
    description: "",
    descBytes: 0,
    providers: [],
    enabled: true,
    invoke: "auto",
  };
  const winA: SkillCatalogItem = {
    ...winSkill,
    id: "repo-local:a:deploy",
    rawPath: "C:\\Work\\repo-a\\.agents\\skills\\deploy\\SKILL.md",
    workspace: {
      projectId: repo.id,
      cwd: "C:\\Work\\repo-a",
      relativeDir: ".agents/skills/deploy",
      skillMdPath: ".agents/skills/deploy/SKILL.md",
    },
  };
  expect(
    resolveSkillChipTarget({
      name: "deploy",
      path: "c:/Work/repo-b/.agents/skills/deploy",
      catalogItems: [winA, winSkill],
    }),
  ).toBe(winSkill);
  expect(
    resolveSkillMarkdownLink({
      href: "c:/Work/repo-b/.agents/skills/deploy/references/guide.md",
      skill: winSkill,
      activeFilePath: winSkill.workspace!.skillMdPath,
      supportingFiles: [
        {
          name: "guide.md",
          relativePath: ".agents/skills/deploy/references/guide.md",
          skillRelativePath: "references/guide.md",
        },
      ],
      catalogItems: [winA, winSkill],
    }),
  ).toEqual({
    kind: "supporting-file",
    relativePath: ".agents/skills/deploy/references/guide.md",
  });
});

it("jumps to sibling skills and opens nested links at the destination workspace path", () => {
  expect(link("../other-skill/SKILL.md")).toEqual({ kind: "skill", skill: sibling });
  expect(link("/installed/other-skill/SKILL.md")).toEqual({ kind: "skill", skill: sibling });
  const doc = {
    kind: "skill",
    skill: sibling,
    initialFile: "skills/other-skill/references/doc.md",
  };
  expect(link("../other-skill/references/doc.md")).toEqual(doc);
  expect(link("skills/other-skill/references/doc.md")).toEqual(doc);
});

it("leaves external links, unknown files, malformed escapes and media to the preview", () => {
  for (const href of [
    "https://example.com",
    "#anchor",
    "mailto:a@example.com",
    "tel:123",
    "t3-thread:abc",
  ]) {
    expect(link(href)).toEqual({ kind: "external" });
  }
  for (const href of [
    "missing.md",
    "%ZZ",
    "../other-skill/logo.png",
    "../other-skill-copy/guide.md",
  ]) {
    expect(link(href)).toEqual({ kind: "unhandled" });
  }
});

it("resolves a composer chip by id, then installed or workspace path, then canonical name", () => {
  const params = skillChipParams("machine", { name: "recall", path: sibling.rawPath }, "thread");
  expect(params).toEqual({
    environmentId: "machine",
    skillId: "path:/installed/other-skill/SKILL.md",
    skillName: "recall",
    skillPath: sibling.rawPath,
    sourceThreadId: "thread",
  });
  const input = {
    catalogItems,
    skillId: params.skillId,
    name: params.skillName,
    path: params.skillPath,
  };
  expect(resolveSkillChipTarget(input)).toBe(sibling);
  expect(resolveSkillChipTarget({ ...input, skillId: skill.id })).toBe(skill);
  expect(resolveSkillChipTarget({ ...input, path: "/app/./skills/other-skill/SKILL.md" })).toBe(
    sibling,
  );
  const draft = skillChipParams("machine", { name: "T3-pstack:RECALL" });
  expect(draft).toEqual({
    environmentId: "machine",
    skillId: "name:T3-pstack:RECALL",
    skillName: "T3-pstack:RECALL",
  });
  expect(resolveSkillChipTarget({ catalogItems, name: draft.skillName })).toBe(skill);
  expect(resolveSkillChipTarget({ catalogItems, skillId: params.skillId })).toBe(sibling);
  expect(resolveSkillChipTarget({ catalogItems, skillId: draft.skillId })).toBe(skill);
  const dupRepo: SkillCatalogItem = {
    ...skill,
    id: "repo-local:other:recall",
    origin: "repo-local",
    rawPath: "/other/.agents/skills/recall/SKILL.md",
    workspace: {
      projectId: other.id,
      cwd: other.workspaceRoot,
      relativeDir: ".agents/skills/recall",
      skillMdPath: ".agents/skills/recall/SKILL.md",
    },
  };
  expect(
    resolveSkillChipTarget({
      catalogItems: [skill, dupRepo],
      name: "recall",
      preferredProjectId: other.id,
    }),
  ).toBe(dupRepo);
  expect(resolveSkillChipTarget({ catalogItems, name: "missing" })).toBeNull();
});

it("quotes selected text with an optional note and only suggests a fork in new upstream threads", () => {
  expect(normalizeSkillCitedText(" \r\n")).toBeNull();
  const text = normalizeSkillCitedText("  First\r\n\r\nSecond  ")!;
  const note = "  Change this. ";
  const quote = "> First\n>\n> Second\n\n";
  expect(buildSkillCopyQuote({ text })).toBe(quote);
  expect(buildSkillCopyQuote({ text, note })).toBe(quote + "Change this.");
  const input = {
    skill: { name: "recall", origin: "t3-pstack" },
    filePath: "references/guide.md",
    text,
    note,
  } as const;
  const current = "In `recall` (`references/guide.md`):\n" + quote + "Change this.";
  expect(buildSkillThreadQuote(input)).toBe(current);
  expect(buildSkillThreadQuote({ ...input, includeForkHint: true })).toContain(
    current + "\n\nt3-pstack skills are upstream-managed. Fork into skills/core",
  );
  expect(buildSkillThreadQuote({ ...input, skill, includeForkHint: true })).toBe(current);
});

it("targets the owning project for edits, then agents, then an active project", () => {
  expect(pickSkillEditProject(skill, [other, agents, repo])).toBe(repo);
  expect(pickSkillEditProject(skill, [other, agents, { ...repo, archivedAt: "2026-01-01" }])).toBe(
    agents,
  );
  expect(pickSkillEditProject(skill, [{ ...agents, isScratch: true }, other])).toBe(other);
});

it("prefills a scratch test ready for dictation, falling back to the edit project", () => {
  const scratch = ProjectId.make("scratch");
  expect(buildSkillTestPrompt(" recall ")).toBe("/recall ");
  expect(buildSkillTestDraft(skill, scratch, [repo])).toEqual({
    projectId: scratch,
    text: "/recall ",
  });
  expect(buildSkillTestDraft(skill, null, [repo])).toEqual({
    projectId: repo.id,
    text: "/recall ",
  });
  expect(buildSkillTestDraft(skill, null, [])).toBeNull();
});
