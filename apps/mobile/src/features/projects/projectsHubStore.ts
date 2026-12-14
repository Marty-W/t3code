import { Atom } from "effect/reactivity";
import type { SpecStatusFilter } from "./specCatalogState";
import type { SortCollapsedBuckets } from "./sortHygieneState";
import { environmentProjects } from "../../state/projects";
import { environmentThreadShells } from "../../state/threads";
import { buildProjectDirectory, type ProjectDirectoryFilter } from "./projectDirectoryState";

export type ProjectsHubSegment = "projects" | "specs" | "sort";

export const projectsHubSegmentAtom = Atom.make<ProjectsHubSegment>("projects").pipe(
  Atom.keepAlive,
);
export const projectDirectoryFilterAtom = Atom.make<ProjectDirectoryFilter>("active").pipe(
  Atom.keepAlive,
);
export const projectsArchivedExpandedAtom = Atom.make(false).pipe(Atom.keepAlive);
export const specStatusFilterAtom = Atom.make<SpecStatusFilter>("active").pipe(Atom.keepAlive);
export const specProjectFilterAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive);
export const sortCollapsedBucketsAtom = Atom.make<SortCollapsedBuckets>({
  mismatches: false,
  staleSpecs: false,
  triageBacklogs: false,
  quietProjects: false,
}).pipe(Atom.keepAlive);

export const projectDirectoryAtom = Atom.make((get) =>
  buildProjectDirectory(
    get(environmentProjects.projectsAtom),
    get(environmentThreadShells.threadShellsAtom),
  ),
);
