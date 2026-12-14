import { ProjectId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import {
  buildSkillCopyQuote,
  buildSkillTestDraft,
  buildSkillTestPrompt,
  buildSkillThreadQuote,
  normalizeSkillCitedText,
  pickSkillEditProject,
} from "./skillCitation";
import { resolveSkillChipTarget, resolveSkillMarkdownLink } from "./skillLinks";
import { skillChipParams } from "./skillParams";
import type { SkillCatalogItem } from "./skillTypes";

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
  expect(link(guide)).toEqual({ kind: "supporting-file", relativePath: guide });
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
