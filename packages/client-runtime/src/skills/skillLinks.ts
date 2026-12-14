import type { SkillCatalogItem, SkillSupportingFile } from "./skillTypes.ts";

export type SkillLinkResolution =
  | { readonly kind: "supporting-file"; readonly relativePath: string }
  | { readonly kind: "skill"; readonly skill: SkillCatalogItem; readonly initialFile?: string }
  | { readonly kind: "external" }
  | { readonly kind: "unhandled" };

const SKILL_MD_SUFFIX = /\/skill\.md$/i;

function normalizePath(path: string) {
  const replaced = path.replaceAll("\\", "/");
  const drive = /^[A-Za-z]:/.exec(replaced)?.[0];
  const rest = drive ? replaced.slice(2) : replaced;
  const parts: string[] = [];
  for (const part of rest.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  const prefix = drive ? `${drive.toLowerCase()}/` : replaced.startsWith("/") ? "/" : "";
  return prefix + parts.join("/");
}

function isAbsolutePath(path: string) {
  return path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
}

function stripSkillFile(path: string) {
  const normalized = normalizePath(path);
  return normalized.replace(SKILL_MD_SUFFIX, "");
}

function compareKey(path: string) {
  return normalizePath(path).replace(SKILL_MD_SUFFIX, "/skill.md");
}

function matchesPath(item: SkillCatalogItem, path: string) {
  const normalized = normalizePath(path);
  const targetDir = stripSkillFile(normalized);
  const rawNormalized = normalizePath(item.rawPath);
  const rawDir = stripSkillFile(rawNormalized);
  if (
    compareKey(rawNormalized) === compareKey(normalized) ||
    (rawDir.length > 0 && rawDir === targetDir)
  ) {
    return true;
  }
  const { workspace } = item;
  if (!workspace) return false;
  const wsFile = normalizePath(`${workspace.cwd}/${workspace.skillMdPath}`);
  const wsDir = stripSkillFile(wsFile);
  return compareKey(wsFile) === compareKey(normalized) || (wsDir.length > 0 && wsDir === targetDir);
}

export function resolveSkillLinkTargetPath(input: {
  readonly href: string;
  readonly skill: SkillCatalogItem;
  readonly activeFilePath: string;
}): string | null {
  const href = input.href.trim();
  if (/^(?:[a-z][\w+.-]+:|#|\/\/)/i.test(href)) return null;
  let path: string;
  try {
    path = decodeURIComponent(href.split(/[?#]/, 1)[0] ?? "");
  } catch {
    return null;
  }
  if (!path) return null;
  const { workspace } = input.skill;
  const cwd = workspace?.cwd ?? stripSkillFile(input.skill.rawPath);
  const active = isAbsolutePath(input.activeFilePath)
    ? input.activeFilePath
    : `${cwd}/${input.activeFilePath}`;
  return normalizePath(isAbsolutePath(path) ? path : `${active}/../${path}`);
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
  if (/^(?:[a-z][\w+.-]+:|#|\/\/)/i.test(href)) return { kind: "external" };
  let path: string;
  try {
    path = decodeURIComponent(href.split(/[?#]/, 1)[0] ?? "");
  } catch {
    return { kind: "unhandled" };
  }
  if (!path) return { kind: "unhandled" };

  const { workspace } = skill;
  const cwd = workspace?.cwd ?? stripSkillFile(skill.rawPath);
  const active = isAbsolutePath(activeFilePath) ? activeFilePath : `${cwd}/${activeFilePath}`;
  const targets = [normalizePath(isAbsolutePath(path) ? path : `${active}/../${path}`)];
  if (workspace && !isAbsolutePath(path) && !/^\.\.?[\\/]/.test(path)) {
    targets.push(normalizePath(`${cwd}/${path}`));
  }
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
    let deepest: {
      readonly item: SkillCatalogItem;
      readonly dirLength: number;
      readonly initialFile: string;
    } | null = null;
    for (const item of catalogItems) {
      if (item.id === skill.id || !item.workspace || !item.workspace.relativeDir) continue;
      const { cwd: itemCwd, relativeDir } = item.workspace;
      const dir = normalizePath(`${itemCwd}/${relativeDir}`);
      if (target.startsWith(`${dir}/`) && (!deepest || dir.length > deepest.dirLength)) {
        deepest = {
          item,
          dirLength: dir.length,
          initialFile: target.slice(normalizePath(itemCwd).replace(/\/$/, "").length + 1),
        };
      }
    }
    if (deepest) {
      return { kind: "skill", skill: deepest.item, initialFile: deepest.initialFile };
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
  readonly skillId?: string | null | undefined;
  readonly name?: string | null | undefined;
  readonly path?: string | null | undefined;
  readonly preferredProjectId?: string | null | undefined;
  readonly catalogItems: readonly SkillCatalogItem[];
}): SkillCatalogItem | null {
  const { catalogItems, skillId, preferredProjectId } = input;
  const byId = catalogItems.find((item) => item.id === skillId);
  if (byId) return byId;
  const effectivePath =
    input.path ?? (skillId?.startsWith("path:") ? skillId.slice("path:".length) : null);
  if (effectivePath) {
    const path = normalizePath(effectivePath);
    const byPath = catalogItems.find((item) => matchesPath(item, path));
    if (byPath) return byPath;
  }
  const effectiveName =
    input.name ?? (skillId?.startsWith("name:") ? skillId.slice("name:".length) : null);
  const name = canonicalName(effectiveName ?? "");
  if (!name) return null;
  const matches = catalogItems.filter((item) => canonicalName(item.name) === name);
  if (preferredProjectId) {
    const inProject = matches.find((item) => item.workspace?.projectId === preferredProjectId);
    if (inProject) return inProject;
  }
  return matches[0] ?? null;
}
