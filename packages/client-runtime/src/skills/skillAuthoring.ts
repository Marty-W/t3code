import type { ProjectId } from "@t3tools/contracts";
import { fileBasename } from "@t3tools/shared/path";
import type { SkillCatalogProject } from "./skillTypes.ts";

export function isAgentsProject(
  project: Pick<SkillCatalogProject, "title" | "workspaceRoot">,
): boolean {
  return (
    project.title.toLowerCase() === "agents" ||
    fileBasename(project.workspaceRoot).toLowerCase() === "agents"
  );
}

export function pickNewSkillProject(
  projects: readonly SkillCatalogProject[],
  preferredProjectId?: ProjectId | null,
): SkillCatalogProject | null {
  const active = projects.filter((project) => !project.archivedAt && !project.isScratch);
  return (
    active.find((project) => project.id === preferredProjectId) ??
    active.find(isAgentsProject) ??
    active[0] ??
    null
  );
}

export function buildNewSkillDraftPrompt(input: {
  readonly project?: Pick<SkillCatalogProject, "title" | "workspaceRoot"> | null;
}): string {
  const target =
    input.project && isAgentsProject(input.project)
      ? "Register it in skills/manifest.toml."
      : "Follow this project's skill conventions.";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- This draft is an agent prompt, not interface copy.
  return `Use writing-for-agents to author a new skill in this project. ${target} Ask for any missing details about goal, trigger, and consumers.\n\nGoal, trigger, and consumers: `;
}
