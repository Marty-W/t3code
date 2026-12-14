import { fileBasename } from "@t3tools/shared/path";
import { useEffect, useEffectEvent, useState } from "react";
import { parseSkillFrontmatter } from "./skillFrontmatter";
import type {
  ParsedSkillFrontmatter,
  SkillCatalogItem,
  SkillDocumentState,
  SkillSupportingFile,
  SkillWorkspaceIo,
  SkillWorkspaceLocation,
} from "./skillTypes";

const MAX_SUPPORTING_DEPTH = 4;
const MAX_SUPPORTING_DIRS = 32;
const IGNORED_SUPPORTING_DIRS = new Set([".git", "node_modules"]);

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
  const prefix = relativeDir ? `${relativeDir}/` : "";
  const files: SkillSupportingFile[] = [];
  const seenFiles = new Set<string>();
  const seenDirs = new Set<string>([relativeDir]);
  let visitedDirs = 0;
  let frontier: string[] = [relativeDir];

  for (let depth = 0; depth <= MAX_SUPPORTING_DEPTH && frontier.length > 0; depth++) {
    const budget = MAX_SUPPORTING_DIRS - visitedDirs;
    if (budget <= 0) break;
    const batch = frontier.slice(0, budget);
    visitedDirs += batch.length;
    const listed = await Promise.all(batch.map((dir) => list(dir)));
    const nextFrontier: string[] = [];
    for (const entries of listed) {
      for (const { path, kind } of entries) {
        if (!path.startsWith(prefix)) continue;
        if (kind === "directory") {
          const name = fileBasename(path);
          if (
            depth < MAX_SUPPORTING_DEPTH &&
            !IGNORED_SUPPORTING_DIRS.has(name) &&
            !seenDirs.has(path)
          ) {
            seenDirs.add(path);
            nextFrontier.push(path);
          }
          continue;
        }
        if (!/\.(?:mdx?|markdown)$/i.test(path) || seenFiles.has(path)) continue;
        const skillRelativePath = path.slice(prefix.length);
        if (skillRelativePath.toLowerCase() !== "skill.md") {
          seenFiles.add(path);
          files.push({ name: fileBasename(path), relativePath: path, skillRelativePath });
        }
      }
    }
    frontier = nextFrontier;
  }
  return files.sort((a, b) => a.skillRelativePath.localeCompare(b.skillRelativePath));
}

function metadataOnly(skill: SkillCatalogItem) {
  return { status: "metadata-only", skill, reason: "outside-known-workspaces" } as const;
}

type LoadedDocument = Exclude<SkillDocumentState, { status: "idle" | "loading" }>;

export async function loadSkillDocument(
  {
    skill,
    filePath,
    cachedSkillFrontmatter,
  }: {
    readonly skill: SkillCatalogItem;
    readonly filePath?: string | null;
    readonly cachedSkillFrontmatter?: ParsedSkillFrontmatter;
  },
  io: SkillWorkspaceIo,
  signal?: AbortSignal,
): Promise<LoadedDocument> {
  const { workspace } = skill;
  if (!workspace) return metadataOnly(skill);
  const activeFilePath = filePath ?? workspace.skillMdPath;
  const listing = listSkillSupportingFiles(workspace, io, signal);
  const isSkillMd = activeFilePath === workspace.skillMdPath;
  const skillMdRead =
    !isSkillMd && !cachedSkillFrontmatter
      ? io
          .readFile(
            { cwd: workspace.cwd, relativePath: workspace.skillMdPath, allowMissing: true },
            signal,
          )
          .then((file) =>
            file.exists === false ? undefined : parseSkillFrontmatter(file.contents),
          )
          .catch(() => undefined)
      : Promise.resolve(cachedSkillFrontmatter);
  try {
    const { contents, truncated } = await io.readFile(
      { cwd: workspace.cwd, relativePath: activeFilePath, allowMissing: false },
      signal,
    );
    const frontmatter = isSkillMd
      ? parseSkillFrontmatter(contents)
      : { ...parseSkillFrontmatter(""), body: contents };
    const skillFrontmatter = isSkillMd ? frontmatter : await skillMdRead;
    return {
      status: "ready",
      skill,
      activeFilePath,
      contents,
      truncated,
      frontmatter,
      ...(skillFrontmatter ? { skillFrontmatter } : {}),
      body: frontmatter.body,
      supportingFiles: await listing,
    };
  } catch (error) {
    const skillFrontmatter = await skillMdRead;
    return {
      status: "error",
      skill,
      activeFilePath,
      message: error instanceof Error ? error.message : String(error),
      ...(skillFrontmatter ? { skillFrontmatter } : {}),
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
    state = metadataOnly(skill);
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
