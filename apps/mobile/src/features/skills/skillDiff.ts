function normalizedPath(path: string) {
  return path
    .replaceAll("\\", "/")
    .replace(/^(?:\.\/)+/, "")
    .replace(/\/+$/, "");
}

export function filterSkillFolderDiffFiles<T extends { readonly path: string }>(
  files: readonly T[],
  skillRelativeDir: string,
): readonly T[] {
  const dir = normalizedPath(skillRelativeDir);
  if (!dir || dir === ".") return files;
  return files.filter((file) => {
    const path = normalizedPath(file.path);
    return path === dir || path.startsWith(`${dir}/`);
  });
}

export function pickSkillDiffSource<
  T extends {
    readonly kind: "working-tree" | "branch-range";
    readonly files: readonly F[];
  },
  F extends { readonly path: string },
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
