import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { skillParamsKey } from "@t3tools/client-runtime/skills/params";
import type { SkillCatalogItem, SkillCatalogProject } from "@t3tools/client-runtime/skills/types";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { Atom } from "effect/reactivity";

import { registerChatOverlay } from "~/components/chat/threadOverlayRetention";
import { appAtomRegistry } from "~/rpc/atomRegistry";

export interface SkillInspectModalTarget {
  readonly threadRef: ScopedThreadRef;
  readonly skillId?: string | undefined;
  readonly skillName?: string | undefined;
  readonly skillPath?: string | undefined;
  readonly skillDescription?: string | null | undefined;
  readonly initialSkill?: SkillCatalogItem | undefined;
  readonly initialFilePath?: string | null | undefined;
  readonly initialMode?: "read" | "edit" | undefined;
}

export type SkillInspectModalState = {
  readonly threadKey: string;
  readonly target: SkillInspectModalTarget;
} | null;

const skillInspectModalAtom = Atom.make<SkillInspectModalState>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("chat:skill-inspect-modal"),
);

export function openSkillInspectModal(target: SkillInspectModalTarget): void {
  appAtomRegistry.set(skillInspectModalAtom, {
    threadKey: scopedThreadKey(target.threadRef),
    target,
  });
}

export function closeSkillInspectModal(): void {
  appAtomRegistry.set(skillInspectModalAtom, null);
}

export function subscribeSkillInspectModal(listener: () => void): () => void {
  return appAtomRegistry.subscribe(skillInspectModalAtom, listener);
}

export function getSkillInspectModalState(): SkillInspectModalState {
  return appAtomRegistry.get(skillInspectModalAtom);
}

export function resolveSkillQueueKey(
  environmentId: EnvironmentId,
  skill: Pick<SkillCatalogItem, "id" | "workspace">,
  projects: readonly Pick<SkillCatalogProject, "id" | "workspaceRoot">[],
): string {
  const base = skillParamsKey({ environmentId, skillId: skill.id });
  const workspace = skill.workspace;
  if (!workspace) return base;
  const owning = projects.find((project) => project.id === workspace.projectId);
  const cwd = normalizeProjectPathForComparison(workspace.cwd);
  if (owning && normalizeProjectPathForComparison(owning.workspaceRoot) === cwd) {
    return base;
  }
  return `${base}::${cwd}`;
}

registerChatOverlay((shown) => {
  const current = appAtomRegistry.get(skillInspectModalAtom);
  if (current !== null && !shown(current.threadKey)) closeSkillInspectModal();
});
