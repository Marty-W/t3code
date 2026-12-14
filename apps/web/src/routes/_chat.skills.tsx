import { createFileRoute } from "@tanstack/react-router";

import {
  SkillsWorkspacePage,
  type SkillsWorkspaceSearch,
} from "../components/skills/SkillsWorkspacePage";

function stringParam(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export const Route = createFileRoute("/_chat/skills")({
  validateSearch: (raw: Record<string, unknown>): SkillsWorkspaceSearch => ({
    env: stringParam(raw.env),
    skill: stringParam(raw.skill),
    file: stringParam(raw.file),
  }),
  component: SkillsWorkspacePage,
});
