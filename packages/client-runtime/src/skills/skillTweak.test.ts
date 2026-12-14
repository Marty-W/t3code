import { AtomRegistry } from "effect/reactivity";
import { expect, it } from "vite-plus/test";
import { skillParamsKey } from "./skillParams.ts";
import {
  buildSkillIterationPrompt,
  buildSkillTextDiff,
  collectEffectiveSkillQueue,
  composeSkillFileDraft,
  computeSkillTriggerDelta,
  parseSkillMarkdownSections,
  removeSkillQueuedNote,
  skillFulltextNoteId,
  upsertSkillQueuedNote,
} from "./skillTweak.ts";
import {
  clearSkillReviewQueue,
  removeSkillReviewNote,
  setSkillFulltextDraft,
  setSkillTriggerDraft,
  skillReviewQueueAtom,
  upsertSkillReviewNote,
} from "./skillTweakStore.ts";
import type { SkillQueuedNote } from "./skillTypes.ts";

it("keeps fenced examples inside the right section and distinguishes repeated headings", () => {
  const example = [
    "````md",
    "## Example",
    "```",
    "## Still fenced",
    "`````",
    "~~~",
    "```",
    "## Hidden",
    "~~~",
  ].join("\r\n");
  const sections = parseSkillMarkdownSections(
    `# Review\rIntro\r\n## Rules\n${example}\n## Rules\nLast`,
  );
  expect(sections.map(({ heading, lineNumber }) => [heading, lineNumber])).toEqual([
    ["Review", 1],
    ["Rules", 3],
    ["Rules", 13],
  ]);
  expect(sections[0]).toMatchObject({ id: "overview", body: "# Review\nIntro" });
  expect(sections[1]?.body).toBe(example.replaceAll("\r\n", "\n"));
  expect(sections[1]?.id).not.toBe(sections[2]?.id);
  expect(parseSkillMarkdownSections("Intro")[0]?.heading).toBe("Overview");
  expect(parseSkillMarkdownSections(" \n## Rules")).toHaveLength(1);
  expect(
    parseSkillMarkdownSections(
      "## Usage\n```foo``` inline span\n## Rules ##\nBody\n## C#\nBody\n## Details #\nBody",
    ).map((s) => s.heading),
  ).toEqual(["Usage", "Rules", "C#", "Details"]);
});

const skillMdPath = "skills/review/SKILL.md";
const original = { originalDescription: "Café", originalInvoke: "auto" } as const;
const draft = { description: "Review code", invoke: "typed" } as const;

it("counts only automatic UTF-8 bytes and clamps a stale catalog total", () => {
  const budget = { ...original, currentTotalAutoBytes: 10 };
  expect(
    computeSkillTriggerDelta({ ...budget, draft: { description: "Café☕", invoke: "auto" } }),
  ).toEqual({
    changed: true,
    originalAutoBytes: 5,
    draftAutoBytes: 8,
    byteDelta: 3,
    projectedTotalAutoBytes: 13,
  });
  expect(computeSkillTriggerDelta({ ...budget, currentTotalAutoBytes: 2, draft })).toEqual({
    changed: true,
    originalAutoBytes: 5,
    draftAutoBytes: 0,
    byteDelta: -5,
    projectedTotalAutoBytes: 0,
  });
  expect(
    computeSkillTriggerDelta({
      ...budget,
      originalInvoke: "typed",
      draft: { description: "Café", invoke: "auto" },
    }),
  ).toMatchObject({ changed: true, byteDelta: 5, projectedTotalAutoBytes: 15 });
  expect(
    computeSkillTriggerDelta({
      ...budget,
      enabled: false,
      draft,
    }),
  ).toEqual({
    changed: true,
    originalAutoBytes: 0,
    draftAutoBytes: 0,
    byteDelta: 0,
    projectedTotalAutoBytes: 10,
  });
});

const annotation: SkillQueuedNote = {
  id: "annotation:1",
  source: "annotation",
  file: skillMdPath,
  quote: "Check tests.\nReport failures.",
  note: "Mention the failing command.",
};
const section: SkillQueuedNote = {
  id: "section:skills/review/guide.md:section-0",
  source: "section-tweak",
  file: "skills/review/guide.md",
  heading: "Rules",
  note: "Add examples.",
};

it("replaces a section in place and drops only the edits that were undone", () => {
  const notes = upsertSkillQueuedNote(upsertSkillQueuedNote([], section), annotation);
  const updated = upsertSkillQueuedNote(notes, { ...section, note: "  List exceptions.  " });
  const queued = collectEffectiveSkillQueue({
    ...original,
    skillMdPath,
    queue: { triggerDraft: draft, notes: updated },
  });
  expect(queued).toEqual([
    expect.objectContaining({ source: "trigger-edit", file: skillMdPath, id: "trigger-edit" }),
    { ...section, note: "List exceptions." },
    annotation,
  ]);
  expect(
    collectEffectiveSkillQueue({
      ...original,
      skillMdPath,
      queue: {
        triggerDraft: { description: "Café", invoke: "auto" },
        notes: upsertSkillQueuedNote(updated, { ...section, note: "  " }),
      },
    }),
  ).toEqual([annotation]);
  expect(removeSkillQueuedNote(updated, annotation.id)).toEqual([
    { ...section, note: "List exceptions." },
  ]);
});

it("hands one draft all three kinds of edits and only forks upstream skills", () => {
  const skill = {
    name: "review",
    origin: "t3-pstack",
    rawPath: "/installed/review/SKILL.md",
  } as const;
  const notes = collectEffectiveSkillQueue({
    ...original,
    skillMdPath,
    queue: { triggerDraft: draft, notes: [annotation, section] },
  });
  const prompt = buildSkillIterationPrompt({ skill, skillMdPath, notes });
  expect(prompt).toContain("`review` skill in `skills/review/SKILL.md`");
  expect(prompt).toContain('Description before: "Café"\nDescription after: "Review code"');
  expect(prompt).toContain("disable-model-invocation: true");
  expect(prompt).toContain("`skills/review/guide.md` · `## Rules`\nAdd examples.");
  expect(prompt).toContain(
    "`skills/review/SKILL.md`\n> Check tests.\n> Report failures.\n\nMention the failing command.",
  );
  expect(prompt).toContain("Fork into skills/core");
  expect(prompt).toContain("shadowed-name list");

  const core = buildSkillIterationPrompt({
    skill: { ...skill, origin: "core" },
    skillMdPath,
    notes: [annotation],
    triggerChange: {
      originalDescription: "Café",
      originalInvoke: "typed",
      draftDescription: "Café",
      draftInvoke: "auto",
    },
  });
  expect(core).toContain("disable-model-invocation: false");
  expect(core).not.toContain("Description before");
  expect(core).not.toContain("Fork into");

  const tracked = buildSkillIterationPrompt({
    skill: {
      name: "review",
      origin: "openbot-local",
      rawPath: "/other/egg/skill-sources/review/SKILL.md",
      workspace: {
        projectId: "fleet" as never,
        cwd: "/other/egg/skill-sources",
        relativeDir: "review",
        skillMdPath: "review/SKILL.md",
      },
    },
    skillMdPath: "review/SKILL.md",
    projectWorkspaceRoot: "/fleet",
    notes: [
      { ...section, file: "review/SKILL.md", lineNumber: 3 },
      {
        ...section,
        id: "section:review/SKILL.md:section-1",
        file: "review/SKILL.md",
        lineNumber: 9,
      },
    ],
  });
  expect(tracked).toContain("`/other/egg/skill-sources/review/SKILL.md`");
  expect(tracked).toContain("`/other/egg/skill-sources/review/SKILL.md` · `## Rules` (line 3)");
  expect(tracked).toContain("`/other/egg/skill-sources/review/SKILL.md` · `## Rules` (line 9)");
});

it("shares edits by skill within an environment and clears only the launched queue", () => {
  const registry = AtomRegistry.make();
  const key = skillParamsKey({ environmentId: "home", skillId: "review" });
  const other = skillParamsKey({ environmentId: "work", skillId: "review" });
  const read = () => registry.get(skillReviewQueueAtom(key));
  try {
    setSkillTriggerDraft(registry, key, draft);
    upsertSkillReviewNote(registry, key, annotation);
    upsertSkillReviewNote(registry, key, section);
    upsertSkillReviewNote(registry, other, section);
    expect(read()).toEqual({ triggerDraft: draft, notes: [annotation, section] });
    removeSkillReviewNote(registry, key, section.id);
    expect(read()).toEqual({ triggerDraft: draft, notes: [annotation] });
    clearSkillReviewQueue(registry, key);
    expect(read()).toEqual({ triggerDraft: null, notes: [] });
    expect(registry.get(skillReviewQueueAtom(other)).notes).toEqual([section]);
  } finally {
    registry.dispose();
  }
});

it("diffs full-text section and file edits, composes section drafts into full text, and folds edits cleanly", () => {
  const contents = [
    "---",
    "name: review",
    "description: Inspect code",
    "---",
    "",
    "# Review",
    "",
    "## Rules",
    "Keep diffs small.",
    "",
    "## Output",
    "List bugs first.",
  ].join("\n");
  const sectionDiff = buildSkillTextDiff(
    skillMdPath,
    "Keep diffs small.",
    "Keep diffs tiny and focused.",
  );
  expect(sectionDiff).toContain("-Keep diffs small.");
  expect(sectionDiff).toContain("+Keep diffs tiny and focused.");
  expect(buildSkillTextDiff(skillMdPath, "Same\r\n", "Same\n")).toBeNull();

  const sectionEdit: SkillQueuedNote = {
    id: `section:${skillMdPath}:section-0`,
    source: "section-tweak",
    file: skillMdPath,
    heading: "Rules",
    lineNumber: 4,
    editedText: "Keep diffs tiny and focused.",
    note: sectionDiff!,
  };
  const composed = composeSkillFileDraft({
    contents,
    filePath: skillMdPath,
    notes: [sectionEdit],
  });
  expect(composed).toContain("description: Inspect code");
  expect(composed).toContain("Keep diffs tiny and focused.");
  expect(composed).toContain("List bugs first.");

  const fullDiff = buildSkillTextDiff(skillMdPath, contents, `${composed}\nInclude repros.`);
  const fullNote: SkillQueuedNote = {
    id: skillFulltextNoteId(skillMdPath),
    source: "fulltext-edit",
    file: skillMdPath,
    editedText: `${composed}\nInclude repros.`,
    note: fullDiff!,
  };
  const prompt = buildSkillIterationPrompt({
    skill: { name: "review", origin: "core", rawPath: "/agents/skills/review/SKILL.md" },
    skillMdPath,
    notes: [sectionEdit, fullNote],
  });
  expect(prompt).toContain("## Section tweaks");
  expect(prompt).toContain("```diff");
  expect(prompt).toContain("## Full-text edits");
  expect(prompt).toContain("+Include repros.");

  const registry = AtomRegistry.make();
  const key = skillParamsKey({ environmentId: "home", skillId: "fulltext-test" });
  try {
    setSkillTriggerDraft(registry, key, draft);
    upsertSkillReviewNote(registry, key, sectionEdit);
    upsertSkillReviewNote(registry, key, annotation);
    setSkillFulltextDraft(registry, key, skillMdPath, fullNote, false);
    const afterBodyEdit = registry.get(skillReviewQueueAtom(key));
    expect(afterBodyEdit.triggerDraft).toEqual(draft);
    expect(afterBodyEdit.notes.map((item) => item.source)).toEqual(["annotation", "fulltext-edit"]);

    setSkillFulltextDraft(registry, key, skillMdPath, fullNote, true);
    expect(registry.get(skillReviewQueueAtom(key)).triggerDraft).toBeNull();
  } finally {
    registry.dispose();
  }
});
