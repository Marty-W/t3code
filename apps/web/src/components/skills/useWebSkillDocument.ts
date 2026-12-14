import { RegistryContext } from "@effect/atom-react";
import {
  loadSkillDocument,
  metadataOnlySkillDocument,
  type LoadedSkillDocument,
} from "@t3tools/client-runtime/skills/document";
import type {
  SkillCatalogItem,
  SkillDocumentState,
  SkillWorkspaceIo,
} from "@t3tools/client-runtime/skills/types";
import type { EnvironmentId } from "@t3tools/contracts";
import type { AtomRegistry } from "effect/reactivity";
import { useContext, useEffect, useEffectEvent, useState } from "react";

import { createWebSkillWorkspaceIo } from "./skillWorkspaceIo";

const ioCache = new WeakMap<AtomRegistry.AtomRegistry, Map<EnvironmentId, SkillWorkspaceIo>>();

function cachedWebSkillWorkspaceIo(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
): SkillWorkspaceIo {
  let byEnvironment = ioCache.get(registry);
  if (!byEnvironment) {
    byEnvironment = new Map();
    ioCache.set(registry, byEnvironment);
  }
  let io = byEnvironment.get(environmentId);
  if (!io) {
    io = createWebSkillWorkspaceIo(registry, environmentId);
    byEnvironment.set(environmentId, io);
  }
  return io;
}

function useWebSkillDocumentWithIo({
  skill,
  initialFilePath,
  io,
}: {
  readonly skill: SkillCatalogItem | null;
  readonly initialFilePath?: string | null | undefined;
  readonly io: SkillWorkspaceIo | null;
}) {
  const key = JSON.stringify([
    skill?.id,
    skill?.workspace?.cwd,
    skill?.workspace?.skillMdPath,
    initialFilePath ?? null,
  ]);
  const startPath =
    skill?.workspace && io ? (initialFilePath ?? skill.workspace.skillMdPath) : null;
  const [request, setRequest] = useState({ key, io, activeFilePath: startPath, sequence: 0 });
  if (request.key !== key || request.io !== io) {
    setRequest({ key, io, activeFilePath: startPath, sequence: request.sequence + 1 });
  }
  const [result, setResult] = useState<{
    readonly sequence: number;
    readonly state: LoadedSkillDocument;
  } | null>(null);
  const selectedSkill = useEffectEvent(() => skill);
  const previousSkillFrontmatter =
    result && result.state.status !== "metadata-only" && result.state.skill.id === skill?.id
      ? result.state.skillFrontmatter
      : undefined;
  const cachedFrontmatter = useEffectEvent(() => previousSkillFrontmatter);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancel stale file RPCs when selection, active file, or environment changes.
  useEffect(() => {
    const selected = selectedSkill();
    const { io: activeIo, activeFilePath, sequence } = request;
    if (!selected || !activeIo || activeFilePath === null) return;
    const controller = new AbortController();
    const cached = cachedFrontmatter();
    void loadSkillDocument(
      {
        skill: selected,
        filePath: activeFilePath,
        ...(cached ? { cachedSkillFrontmatter: cached } : {}),
      },
      activeIo,
      controller.signal,
    ).then((state) => {
      if (!controller.signal.aborted) {
        setResult({ sequence, state });
      }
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

export function useWebSkillDocument(input: {
  readonly environmentId: EnvironmentId | null;
  readonly skill: SkillCatalogItem | null;
  readonly initialFilePath?: string | null | undefined;
  readonly io?: SkillWorkspaceIo | null | undefined;
}) {
  const registry = useContext(RegistryContext);
  const io =
    input.io !== undefined
      ? input.io
      : input.environmentId === null
        ? null
        : cachedWebSkillWorkspaceIo(registry, input.environmentId);
  return useWebSkillDocumentWithIo({
    skill: input.skill,
    initialFilePath: input.initialFilePath ?? null,
    io,
  });
}
