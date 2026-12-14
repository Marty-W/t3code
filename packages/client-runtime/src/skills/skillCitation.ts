import type { ProjectId } from "@t3tools/contracts";
import {
  formatIssueCommentQuote as buildSkillCopyQuote,
  mergeQuotedTextIntoDraft as mergeSkillDraftText,
  normalizeIssueCitedText as normalizeSkillCitedText,
} from "../issueCitation.ts";
import { pickNewSkillProject } from "./skillAuthoring.ts";
import type { SkillCatalogItem, SkillCatalogProject } from "./skillTypes.ts";

export { buildSkillCopyQuote, mergeSkillDraftText, normalizeSkillCitedText };

export const SKILL_FORK_HINT =
  "t3-pstack skills are upstream-managed. Fork into skills/core in the owning repo and update the shadowed-name list unless editing the vendored plugin is intentional.";

export interface SkillCitationDraft {
  readonly text: string;
  readonly fileLabel: string;
  readonly filePath: string;
}

export function buildSkillThreadQuote(input: {
  readonly skill: Pick<SkillCatalogItem, "name" | "origin">;
  readonly filePath: string;
  readonly text: string;
  readonly note?: string;
  readonly includeForkHint?: boolean;
}): string {
  const header = `In \`${input.skill.name}\` (\`${input.filePath}\`):`;
  const quote = `${header}\n${buildSkillCopyQuote(input)}`;
  if (!input.includeForkHint || input.skill.origin !== "t3-pstack") return quote;
  return `${quote.trimEnd()}\n\n${SKILL_FORK_HINT}\n\n`;
}

export function buildSkillTestPrompt(skillName: string): string {
  return `/${skillName.trim()} `;
}

export function pickSkillEditProject(
  skill: SkillCatalogItem,
  projects: readonly SkillCatalogProject[],
): SkillCatalogProject | null {
  return pickNewSkillProject(projects, skill.workspace?.projectId);
}

export function buildSkillTestDraft(
  skill: SkillCatalogItem,
  scratchId: ProjectId | null,
  projects: readonly SkillCatalogProject[],
) {
  const projectId = scratchId ?? pickSkillEditProject(skill, projects)?.id;
  return projectId ? { projectId, text: buildSkillTestPrompt(skill.name) } : null;
}
