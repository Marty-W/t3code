import { fileBasename } from "@t3tools/shared/path";
import { useEffect, useEffectEvent, useState } from "react";
import { parseSkillFrontmatter } from "./skillFrontmatter";
import type {
  SkillCatalogItem,
  SkillDocumentState,
  SkillSupportingFile,
  SkillWorkspaceIo,
  SkillWorkspaceLocation,
} from "./skillTypes";

export async function listSkillSupportingFiles(
  workspace: SkillWorkspaceLocation,
  io: SkillWorkspaceIo,
  signal?: AbortSignal,
): Promise<SkillSupportingFile[]> {
  const { cwd, relativeDir } = workspace;
  async function list(directoryPath: string) {
    if (signal?.aborted) return [];
    try {
      const { entries } = await io.listEntries({ cwd, directoryPath }, signal);
      return entries;
    } catch {
      return [];
    }
  }
  const entries = await list(relativeDir);
  const directories = entries.filter((entry) => entry.kind === "directory").slice(0, 12);
  const nested = await Promise.all(directories.map((entry) => list(entry.path)));
  const prefix = relativeDir ? `${relativeDir}/` : "";
  const files: SkillSupportingFile[] = [];
  for (const { path, kind } of [...entries, ...nested.flat()]) {
    if (kind !== "file" || !path.startsWith(prefix) || !/\.(?:mdx?|markdown)$/i.test(path))
      continue;
    const skillRelativePath = path.slice(prefix.length);
    if (skillRelativePath.toLowerCase() !== "skill.md") {
      files.push({ name: fileBasename(path), relativePath: path, skillRelativePath });
    }
  }
  return files.sort((a, b) => a.skillRelativePath.localeCompare(b.skillRelativePath));
}

function metadataOnly(skill: SkillCatalogItem) {
  return { status: "metadata-only", skill, reason: "outside-known-workspaces" } as const;
}

type LoadedDocument = Exclude<SkillDocumentState, { status: "idle" | "loading" }>;

export async function loadSkillDocument(
  { skill, filePath }: { readonly skill: SkillCatalogItem; readonly filePath?: string | null },
  io: SkillWorkspaceIo,
  signal?: AbortSignal,
): Promise<LoadedDocument> {
  const { workspace } = skill;
  if (!workspace) return metadataOnly(skill);
  const activeFilePath = filePath ?? workspace.skillMdPath;
  const listing = listSkillSupportingFiles(workspace, io, signal);
  try {
    const { contents, truncated } = await io.readFile(
      { cwd: workspace.cwd, relativePath: activeFilePath, allowMissing: false },
      signal,
    );
    const frontmatter =
      activeFilePath === workspace.skillMdPath
        ? parseSkillFrontmatter(contents)
        : { ...parseSkillFrontmatter(""), body: contents };
    return {
      status: "ready",
      skill,
      activeFilePath,
      contents,
      truncated,
      frontmatter,
      body: frontmatter.body,
      supportingFiles: await listing,
    };
  } catch (error) {
    return {
      status: "error",
      skill,
      activeFilePath,
      message: error instanceof Error ? error.message : String(error),
      supportingFiles: await listing,
    };
  }
}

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
  const [result, setResult] = useState<{ sequence: number; state: LoadedDocument } | null>(null);
  const selectedSkill = useEffectEvent(() => skill);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancel the previous file RPCs when selection or environment changes.
  useEffect(() => {
    const selected = selectedSkill();
    const { io, activeFilePath, sequence } = request;
    if (!selected || !io || activeFilePath === null) return;
    const controller = new AbortController();
    void loadSkillDocument(
      { skill: selected, filePath: activeFilePath },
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
    state = metadataOnly(skill);
  } else if (skill && activeFilePath !== null) {
    state =
      result?.sequence === request.sequence
        ? { ...result.state, skill }
        : { status: "loading", skill, activeFilePath };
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
