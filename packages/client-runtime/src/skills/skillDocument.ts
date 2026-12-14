import { fileBasename } from "@t3tools/shared/path";
import { parseSkillFrontmatter } from "./skillFrontmatter.ts";
import type {
  ParsedSkillFrontmatter,
  SkillCatalogItem,
  SkillDocumentState,
  SkillSupportingFile,
  SkillWorkspaceIo,
  SkillWorkspaceLocation,
} from "./skillTypes.ts";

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

export function metadataOnlySkillDocument(skill: SkillCatalogItem) {
  return { status: "metadata-only", skill, reason: "outside-known-workspaces" } as const;
}

export type LoadedSkillDocument = Exclude<SkillDocumentState, { status: "idle" | "loading" }>;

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
): Promise<LoadedSkillDocument> {
  const { workspace } = skill;
  if (!workspace) return metadataOnlySkillDocument(skill);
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
