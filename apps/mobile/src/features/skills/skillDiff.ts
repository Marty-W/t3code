import { workspaceRelativeFilePath } from "@t3tools/shared/path";

function normalizedPath(path: string) {
  return path
    .replaceAll("\\", "/")
    .replace(/^(?:\.\/)+/, "")
    .replace(/\/+$/, "");
}

function isInsideDir(filePath: string, dir: string) {
  const path = normalizedPath(filePath);
  return path === dir || path.startsWith(`${dir}/`);
}

export function resolveSkillDiffFolder(input: {
  readonly cwd: string;
  readonly relativeDir: string;
  readonly repoRootPath?: string | null;
}): string {
  const relativeDir = normalizedPath(input.relativeDir);
  if (!input.repoRootPath) return relativeDir;
  const cwdPrefix = workspaceRelativeFilePath(input.cwd, input.repoRootPath);
  if (cwdPrefix === null || cwdPrefix === "." || cwdPrefix === "") return relativeDir;
  const prefix = normalizedPath(cwdPrefix);
  return relativeDir && relativeDir !== "." ? `${prefix}/${relativeDir}` : prefix;
}

export function filterSkillFolderDiffFiles<
  T extends { readonly path: string; readonly previousPath?: string | null },
>(files: readonly T[], skillRelativeDir: string): readonly T[] {
  const dir = normalizedPath(skillRelativeDir);
  if (!dir || dir === ".") return files;
  return files.filter(
    (file) =>
      isInsideDir(file.path, dir) ||
      (typeof file.previousPath === "string" &&
        file.previousPath.length > 0 &&
        isInsideDir(file.previousPath, dir)),
  );
}

export function pickSkillDiffSource<
  T extends {
    readonly kind: "working-tree" | "branch-range";
    readonly files: readonly F[];
  },
  F extends { readonly path: string; readonly previousPath?: string | null },
>(sources: readonly T[], skillRelativeDir: string) {
  for (const kind of ["working-tree", "branch-range"] as const) {
    for (const source of sources) {
      if (source.kind !== kind) continue;
      const files = filterSkillFolderDiffFiles<T["files"][number]>(source.files, skillRelativeDir);
      if (files.length > 0) return { source, files };
    }
  }
  return null;
}
