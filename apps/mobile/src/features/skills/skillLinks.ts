import type { SkillCatalogItem, SkillSupportingFile } from "./skillTypes";

export type SkillLinkResolution =
  | { readonly kind: "supporting-file"; readonly relativePath: string }
  | { readonly kind: "skill"; readonly skill: SkillCatalogItem; readonly initialFile?: string }
  | { readonly kind: "external" }
  | { readonly kind: "unhandled" };

function normalizePath(path: string) {
  const parts: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return (path.startsWith("/") ? "/" : "") + parts.join("/");
}

function matchesPath(item: SkillCatalogItem, path: string) {
  const { workspace } = item;
  const raw = normalizePath(item.rawPath);
  return (
    raw === path ||
    `${raw}/SKILL.md` === path ||
    (workspace !== null && normalizePath(`${workspace.cwd}/${workspace.skillMdPath}`) === path)
  );
}

export function resolveSkillMarkdownLink(input: {
  readonly href: string;
  readonly skill: SkillCatalogItem;
  readonly activeFilePath: string;
  readonly supportingFiles: readonly SkillSupportingFile[];
  readonly catalogItems: readonly SkillCatalogItem[];
}): SkillLinkResolution {
  const { skill, activeFilePath, supportingFiles, catalogItems } = input;
  const href = input.href.trim();
  if (/^(?:[a-z][\w+.-]*:|#|\/\/)/i.test(href)) return { kind: "external" };
  let path: string;
  try {
    path = decodeURIComponent(href.split(/[?#]/, 1)[0] ?? "");
  } catch {
    return { kind: "unhandled" };
  }
  if (!path) return { kind: "unhandled" };

  const { workspace } = skill;
  const cwd = workspace?.cwd ?? normalizePath(skill.rawPath).replace(/\/SKILL\.md$/i, "");
  const active = activeFilePath.startsWith("/") ? activeFilePath : `${cwd}/${activeFilePath}`;
  const targets = [normalizePath(path.startsWith("/") ? path : `${active}/../${path}`)];
  if (workspace && !/^(?:\/|\.\.?\/)/.test(path)) targets.push(normalizePath(`${cwd}/${path}`));
  for (const target of targets) {
    if (workspace && matchesPath(skill, target)) {
      return { kind: "supporting-file", relativePath: workspace.skillMdPath };
    }
    const file = supportingFiles.find(
      (entry) => normalizePath(`${cwd}/${entry.relativePath}`) === target,
    );
    if (file) return { kind: "supporting-file", relativePath: file.relativePath };
  }
  for (const target of targets) {
    const match = catalogItems.find((item) => matchesPath(item, target));
    if (match) return { kind: "skill", skill: match };
    if (!/\.(?:mdx?|markdown)$/i.test(target)) continue;
    for (const item of catalogItems) {
      if (item.id === skill.id || !item.workspace) continue;
      const { cwd, relativeDir } = item.workspace;
      const dir = normalizePath(`${cwd}/${relativeDir}`);
      if (target.startsWith(`${dir}/`)) {
        return {
          kind: "skill",
          skill: item,
          initialFile: target.slice(normalizePath(cwd).replace(/\/$/, "").length + 1),
        };
      }
    }
  }
  return { kind: "unhandled" };
}

function canonicalName(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/^(?:t3-)?pstack:/, "");
}

export function resolveSkillChipTarget(input: {
  readonly skillId?: string | null;
  readonly name?: string | null;
  readonly path?: string | null;
  readonly catalogItems: readonly SkillCatalogItem[];
}): SkillCatalogItem | null {
  const { catalogItems, skillId } = input;
  const byId = catalogItems.find((item) => item.id === skillId);
  if (byId) return byId;
  if (input.path) {
    const path = normalizePath(input.path);
    const byPath = catalogItems.find((item) => matchesPath(item, path));
    if (byPath) return byPath;
  }
  const name = canonicalName(input.name ?? "");
  return name ? (catalogItems.find((item) => canonicalName(item.name) === name) ?? null) : null;
}
