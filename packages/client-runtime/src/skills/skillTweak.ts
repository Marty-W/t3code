import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { createTwoFilesPatch } from "diff";
import { buildSkillCopyQuote, SKILL_FORK_HINT } from "./skillCitation.ts";
import { splitSkillFrontmatterRaw, utf8ByteLength } from "./skillFrontmatter.ts";
import type { SkillCatalogItem, SkillQueuedNote, SkillWorkspaceLocation } from "./skillTypes.ts";

export const SKILL_OVERVIEW_HEADING = "Overview";

export interface SkillMarkdownSection {
  readonly id: string;
  readonly heading: string;
  readonly body: string;
  readonly lineNumber: number;
  readonly startLine: number;
  readonly endLine: number;
}

export function parseSkillMarkdownSections(body: string): readonly SkillMarkdownSection[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const sections: SkillMarkdownSection[] = [];
  let fence: string | undefined;
  let title: string | undefined;
  let heading: string | undefined;
  let start = 0;
  let index = 0;

  function finish(end: number) {
    const content = lines.slice(start, end).join("\n").trim();
    if (heading !== undefined) {
      sections.push({
        id: `section-${index++}`,
        heading,
        body: content,
        lineNumber: start,
        startLine: start,
        endLine: end,
      });
    } else if (content) {
      sections.push({
        id: "overview",
        heading: title ?? SKILL_OVERVIEW_HEADING,
        body: content,
        lineNumber: 1,
        startLine: start,
        endLine: end,
      });
    }
  }

  for (const [i, line] of lines.entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker?.[1]?.startsWith(fence) && !marker[2]?.trim()) fence = undefined;
      continue;
    }
    if (marker && !(marker[1]!.startsWith("`") && marker[2]!.includes("`"))) {
      fence = marker[1];
      continue;
    }
    const next = /^ {0,3}(#{1,2})[ \t]+(\S.*)$/.exec(line);
    if (!next) continue;
    const text = next[2]!.replace(/[ \t]+#+[ \t]*$/, "").trim();
    if (!text) continue;
    if (next[1] === "#") {
      title ??= text;
      continue;
    }
    finish(i);
    heading = text;
    start = i + 1;
  }
  finish(lines.length);
  return sections;
}

export function normalizeSkillLineEndings(value: string) {
  return value.replace(/\r\n?/g, "\n");
}

export function skillFulltextNoteId(filePath: string) {
  return `fulltext:${filePath}`;
}

export function buildSkillTextDiff(filePath: string, before: string, after: string): string | null {
  const original = normalizeSkillLineEndings(before);
  const edited = normalizeSkillLineEndings(after);
  if (original === edited) return null;
  const patch = createTwoFilesPatch(filePath, filePath, original, edited, undefined, undefined, {
    context: 2,
  });
  return patch.replace(/^=+\r?\n/, "").trim();
}

export function composeSkillFileDraft(input: {
  readonly contents: string;
  readonly filePath: string;
  readonly notes: readonly SkillQueuedNote[];
}): string {
  const { contents, filePath, notes } = input;
  const fulltext = notes.find(
    (item) =>
      item.source === "fulltext-edit" && item.file === filePath && item.editedText !== undefined,
  );
  if (fulltext?.editedText !== undefined) return fulltext.editedText;
  const sectionEdits = new Map<string, string>();
  for (const item of notes) {
    if (
      item.source === "section-tweak" &&
      item.file === filePath &&
      item.editedText !== undefined
    ) {
      sectionEdits.set(item.id, normalizeSkillLineEndings(item.editedText));
    }
  }
  if (sectionEdits.size === 0) return normalizeSkillLineEndings(contents);
  const { rawFrontmatter, rawBody } = splitSkillFrontmatterRaw(normalizeSkillLineEndings(contents));
  const sections = parseSkillMarkdownSections(rawBody);
  const lines = rawBody.split("\n");
  for (const section of [...sections].reverse()) {
    const edited = sectionEdits.get(`section:${filePath}:${section.id}`);
    if (edited === undefined) continue;
    let lead = section.startLine;
    while (lead < section.endLine && lines[lead]?.trim() === "") lead += 1;
    let trail = section.endLine;
    while (trail > lead && lines[trail - 1]?.trim() === "") trail -= 1;
    const replacement = edited ? edited.split("\n") : [];
    lines.splice(lead, trail - lead, ...replacement);
  }
  return `${rawFrontmatter}${lines.join("\n")}`;
}

export interface SkillTriggerDraft {
  readonly description: string;
  readonly invoke: SkillCatalogItem["invoke"];
}

interface OriginalTrigger {
  readonly originalDescription: string;
  readonly originalInvoke: SkillCatalogItem["invoke"];
}

export interface SkillTriggerDelta {
  readonly changed: boolean;
  readonly originalAutoBytes: number;
  readonly draftAutoBytes: number;
  readonly byteDelta: number;
  readonly projectedTotalAutoBytes: number;
}

export function computeSkillTriggerDelta(
  input: OriginalTrigger & {
    readonly draft: SkillTriggerDraft;
    readonly currentTotalAutoBytes: number;
    readonly enabled?: boolean;
  },
): SkillTriggerDelta {
  const { originalDescription, originalInvoke, draft, currentTotalAutoBytes } = input;
  const enabled = input.enabled !== false;
  const originalAutoBytes =
    enabled && originalInvoke === "auto" ? utf8ByteLength(originalDescription) : 0;
  const draftAutoBytes = enabled && draft.invoke === "auto" ? utf8ByteLength(draft.description) : 0;
  const byteDelta = draftAutoBytes - originalAutoBytes;
  return {
    changed: draft.description !== originalDescription || draft.invoke !== originalInvoke,
    originalAutoBytes,
    draftAutoBytes,
    byteDelta,
    projectedTotalAutoBytes: Math.max(0, currentTotalAutoBytes + byteDelta),
  };
}

export interface SkillReviewQueueState {
  readonly triggerDraft: SkillTriggerDraft | null;
  readonly notes: readonly SkillQueuedNote[];
}

export const EMPTY_SKILL_REVIEW_QUEUE: SkillReviewQueueState = { triggerDraft: null, notes: [] };

export function removeSkillQueuedNote(
  notes: readonly SkillQueuedNote[],
  id: string,
): readonly SkillQueuedNote[] {
  return notes.filter((note) => note.id !== id);
}

export function upsertSkillQueuedNote(
  notes: readonly SkillQueuedNote[],
  next: SkillQueuedNote,
): readonly SkillQueuedNote[] {
  const note = next.note.trim();
  if (!note) return removeSkillQueuedNote(notes, next.id);
  const updated = { ...next, note };
  if (!notes.some(({ id }) => id === next.id)) return [...notes, updated];
  return notes.map((item) => (item.id === next.id ? updated : item));
}

function buildTriggerQueuedNote(
  input: OriginalTrigger & {
    readonly file: string;
    readonly draft: SkillTriggerDraft | null;
  },
): SkillQueuedNote | null {
  const { file, originalDescription, originalInvoke, draft } = input;
  if (!draft) return null;
  const changes: string[] = [];
  if (draft.description !== originalDescription) {
    changes.push(
      `Description before: ${JSON.stringify(originalDescription)}\nDescription after: ${JSON.stringify(draft.description)}`,
    );
  }
  if (draft.invoke !== originalInvoke) {
    changes.push(
      `Invocation: ${originalInvoke} → ${draft.invoke}. Set \`disable-model-invocation: ${draft.invoke === "typed"}\` in the frontmatter.`,
    );
  }
  return changes.length
    ? { id: "trigger-edit", source: "trigger-edit", file, note: changes.join("\n") }
    : null;
}

export function collectEffectiveSkillQueue(
  input: OriginalTrigger & {
    readonly queue: SkillReviewQueueState;
    readonly skillMdPath: string;
  },
): readonly SkillQueuedNote[] {
  const trigger = buildTriggerQueuedNote({
    ...input,
    file: input.skillMdPath,
    draft: input.queue.triggerDraft,
  });
  return trigger ? [trigger, ...input.queue.notes] : input.queue.notes;
}

function promptFilePath(
  relativePath: string,
  workspace: SkillWorkspaceLocation | null | undefined,
  projectWorkspaceRoot: string | null | undefined,
) {
  if (
    workspace &&
    projectWorkspaceRoot &&
    normalizeProjectPathForComparison(workspace.cwd) !==
      normalizeProjectPathForComparison(projectWorkspaceRoot)
  ) {
    const base = workspace.cwd.replace(/[\\/]+$/, "");
    return `${base}/${relativePath.replace(/^[\\/]+/, "")}`;
  }
  return relativePath;
}

export function buildSkillIterationPrompt(input: {
  readonly skill: Pick<SkillCatalogItem, "name" | "origin" | "rawPath"> & {
    readonly workspace?: SkillWorkspaceLocation | null;
  };
  readonly skillMdPath: string;
  readonly projectWorkspaceRoot?: string | null;
  readonly notes: readonly SkillQueuedNote[];
  readonly triggerChange?:
    | (OriginalTrigger & {
        readonly draftDescription: string;
        readonly draftInvoke: SkillCatalogItem["invoke"];
      })
    | null;
}): string {
  const { skill, skillMdPath, projectWorkspaceRoot, notes, triggerChange } = input;
  const formatFile = (path: string) => promptFilePath(path, skill.workspace, projectWorkspaceRoot);
  const targetSkillPath = skillMdPath ? formatFile(skillMdPath) : skill.rawPath;
  const parts = [`Update the \`${skill.name}\` skill in \`${targetSkillPath}\`.`];
  if (skill.origin === "t3-pstack") parts.push(SKILL_FORK_HINT);
  const trigger = triggerChange
    ? buildTriggerQueuedNote({
        ...triggerChange,
        file: skillMdPath,
        draft: { description: triggerChange.draftDescription, invoke: triggerChange.draftInvoke },
      })
    : notes.find(({ source }) => source === "trigger-edit");
  if (trigger) parts.push(`## Trigger and invocation\n${trigger.note}`);
  const sections = notes.filter(({ source }) => source === "section-tweak");
  if (sections.length) {
    parts.push("## Section tweaks");
    for (const section of sections) {
      const isOverview = section.id.endsWith(":overview");
      const target = isOverview ? "Preamble" : `## ${section.heading}`;
      const location =
        !isOverview && section.lineNumber !== undefined ? ` (line ${section.lineNumber})` : "";
      const body =
        section.editedText !== undefined ? `\`\`\`diff\n${section.note}\n\`\`\`` : section.note;
      parts.push(`\`${formatFile(section.file)}\` · \`${target}\`${location}\n${body}`);
    }
  }
  const fulltextEdits = notes.filter(({ source }) => source === "fulltext-edit");
  if (fulltextEdits.length) {
    parts.push("## Full-text edits");
    for (const edit of fulltextEdits) {
      parts.push(`\`${formatFile(edit.file)}\`\n\`\`\`diff\n${edit.note}\n\`\`\``);
    }
  }
  const annotations = notes.filter(({ source }) => source === "annotation");
  if (annotations.length) {
    parts.push("## Passage annotations");
    for (const { file, quote, note } of annotations) {
      parts.push(`\`${formatFile(file)}\`\n${buildSkillCopyQuote({ text: quote ?? "", note })}`);
    }
  }
  return parts.join("\n\n");
}
