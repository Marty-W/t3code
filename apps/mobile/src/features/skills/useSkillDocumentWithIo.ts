import {
  listSkillSupportingFiles,
  loadSkillDocument,
  metadataOnlySkillDocument,
  type LoadedSkillDocument,
} from "@t3tools/client-runtime/skills/document";
import type {
  SkillCatalogItem,
  SkillDocumentState,
  SkillWorkspaceIo,
} from "@t3tools/client-runtime/skills/types";
import { useEffect, useEffectEvent, useState } from "react";

export { listSkillSupportingFiles, loadSkillDocument };

export function useSkillDocumentWithIo({
  skill,
  initialFilePath,
  io,
}: {
  readonly skill: SkillCatalogItem | null;
  readonly initialFilePath?: string | null;
  readonly io: SkillWorkspaceIo | null;
}) {
  const key = JSON.stringify([
    skill?.id,
    skill?.workspace?.cwd,
    skill?.workspace?.skillMdPath,
    initialFilePath,
  ]);
  const startPath =
    skill?.workspace && io ? (initialFilePath ?? skill.workspace.skillMdPath) : null;
  const [request, setRequest] = useState({ key, io, activeFilePath: startPath, sequence: 0 });
  if (request.key !== key || request.io !== io) {
    setRequest({ key, io, activeFilePath: startPath, sequence: request.sequence + 1 });
  }
  const [result, setResult] = useState<{ sequence: number; state: LoadedSkillDocument } | null>(
    null,
  );
  const selectedSkill = useEffectEvent(() => skill);
  const previousSkillFrontmatter =
    result && result.state.status !== "metadata-only" && result.state.skill.id === skill?.id
      ? result.state.skillFrontmatter
      : undefined;
  const cachedFrontmatter = useEffectEvent(() => previousSkillFrontmatter);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancel the previous file RPCs when selection or environment changes.
  useEffect(() => {
    const selected = selectedSkill();
    const { io, activeFilePath, sequence } = request;
    if (!selected || !io || activeFilePath === null) return;
    const controller = new AbortController();
    void loadSkillDocument(
      {
        skill: selected,
        filePath: activeFilePath,
        cachedSkillFrontmatter: cachedFrontmatter(),
      },
      io,
      controller.signal,
    ).then((state) => {
      if (!controller.signal.aborted) setResult({ sequence, state });
    });
    return () => controller.abort();
  }, [request]);
  const { activeFilePath } = request;
  let state: SkillDocumentState = { status: "idle" };
  if (skill && !skill.workspace) {
    state = metadataOnlySkillDocument(skill);
  } else if (skill && activeFilePath !== null) {
    const previousSupportingFiles =
      result && result.state.status !== "metadata-only" && result.state.skill.id === skill.id
        ? result.state.supportingFiles
        : undefined;
    state =
      result?.sequence === request.sequence
        ? { ...result.state, skill }
        : {
            status: "loading",
            skill,
            activeFilePath,
            ...(previousSupportingFiles ? { supportingFiles: previousSupportingFiles } : {}),
            ...(previousSkillFrontmatter ? { skillFrontmatter: previousSkillFrontmatter } : {}),
          };
  }
  function selectFile(relativePath: string) {
    if (activeFilePath === null) return;
    setRequest((current) => ({
      ...current,
      activeFilePath: relativePath,
      sequence: current.sequence + 1,
    }));
  }
  function refresh() {
    setRequest((current) => ({ ...current, sequence: current.sequence + 1 }));
  }
  return { state, activeFilePath, selectFile, refresh };
}
