import type { IssueListFilters, IssueProjectFilter } from "@t3tools/client-runtime/issue-list";
import type { IssueInvolvement, IssueListState } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

export { issueSearchQuery, unofferedIssueFilters } from "@t3tools/client-runtime/issue-list";

export const issueListStateAtom = Atom.make<IssueListState>("open");
export const issueInvolvementAtom = Atom.make<IssueInvolvement>("all");

/** Shared by the list and the sheets that search a tracker for a label or person. */
export const issueListFiltersAtom = Atom.make<IssueListFilters>({
  labels: [],
  assignee: null,
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:issues:list-filters"));

/** Shared across compact and split issue lists so workspace layout changes keep the selected project. */
export const issueProjectFilterAtom = Atom.make<IssueProjectFilter | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:issues:project-filter"),
);
