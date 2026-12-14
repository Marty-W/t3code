import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";

export function buildProjectBriefingPrompt({
  project,
  openSpecCount,
  triageCount,
}: {
  readonly project: Pick<EnvironmentProject, "title" | "workspaceRoot" | "trackedFolders">;
  readonly openSpecCount?: number | null;
  readonly triageCount?: number | null;
}): string {
  const siblings = project.trackedFolders ?? [];
  const specs = openSpecCount == null ? "" : ` (${openSpecCount})`;
  const triage = triageCount == null ? "" : ` (${triageCount})`;
  return [
    `Give me a brief, read-only report on ${project.title}.`,
    `Workspace root: ${project.workspaceRoot}`,
    ...(siblings.length
      ? ["Tracked sibling folders:", ...siblings.map(({ name, path }) => `- ${name}: ${path}`)]
      : []),
    "",
    "1. Git state for the root and each tracked sibling: branch, dirty working tree, and recent commits.",
    `2. Open specs${specs} and triage issues${triage}. Summarize what needs attention.`,
    "3. setup-project readiness: check AGENTS.md, the verify skill, and the issue tracker binding.",
    "Wait for follow-up instructions before making changes.",
  ].join("\n");
}

export function buildSpecResumeDraft({
  key,
  title,
}: {
  readonly key: string;
  readonly title: string;
}): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- This draft is an agent prompt, not interface copy.
  return `Resume work on ${key}: ${title}`;
}
