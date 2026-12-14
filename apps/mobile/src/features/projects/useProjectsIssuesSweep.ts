import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { Effect, Equal } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";

import { appAtomRegistry } from "../../state/atom-registry";
import { issueEnvironment, issueListRefreshRevisionAtom } from "../../state/issues";
import { environmentProjects } from "../../state/projects";
import { environmentServerConfigsAtom } from "../../state/server";
import { workspaceConnections } from "../../state/workspace";
import {
  collectSpecEntries,
  fetchClosedPlanningSpecsSweep,
  fetchOpenIssuesSweep,
} from "./specCatalogState";

const revisionAtom = Atom.make(0).pipe(Atom.keepAlive);

export function refreshProjectsIssuesSweep() {
  appAtomRegistry.update(revisionAtom, (revision) => revision + 1);
}

const targetsAtom = Atom.make((get) => {
  const configs = get(environmentServerConfigsAtom);
  return get(workspaceConnections.environmentsAtom)
    .filter(
      ({ environmentId, connectionState }) =>
        connectionState === "connected" &&
        configs.get(environmentId)?.environment.capabilities.issues === true,
    )
    .map(({ environmentId }) => environmentId)
    .sort();
}).pipe(Atom.withEquality(Equal.equals));

function sweepAtom(fetchSweep: typeof fetchOpenIssuesSweep) {
  return Atom.make((get) => {
    const targets = get(targetsAtom);
    const revision = get(revisionAtom) + get(issueListRefreshRevisionAtom);
    const registry = get.registry;
    return Effect.forEach(
      targets,
      (environmentId) =>
        Effect.promise(async (signal) => {
          const sweep = await fetchSweep(async (input) => {
            signal.throwIfAborted();
            const result = await runAtomCommand(
              registry,
              issueEnvironment.listPage,
              {
                environmentId,
                input: revision > 0 && !input.cursors ? { ...input, refresh: true } : input,
              },
              { reportFailure: false, signal },
            );
            if (result._tag === "Failure") throw squashAtomCommandFailure(result);
            return result.value;
          });
          return { ...sweep, entries: sweep.entries.map((entry) => ({ ...entry, environmentId })) };
        }),
      { concurrency: 3 },
    ).pipe(
      Effect.map((results) => ({
        targets,
        entries: results.flatMap((result) => result.entries),
        errors: results.flatMap((result) => result.errors),
        truncated: results.some((result) => result.truncated),
      })),
    );
  }).pipe(Atom.keepAlive);
}

const openAtom = sweepAtom(fetchOpenIssuesSweep);
const closedAtom = sweepAtom(fetchClosedPlanningSpecsSweep);
const empty: ReadonlyArray<EnvironmentIssueEntry> = [];

function projectsIssuesAtom(includeClosed: boolean) {
  return Atom.make((get) => {
    const targets = get(targetsAtom);
    const open = get(openAtom);
    const closed = includeClosed ? get(closedAtom) : null;
    const current = (result: typeof open | null) =>
      result && AsyncResult.isSuccess(result) && result.value.targets === targets
        ? result.value
        : null;
    const openResult = current(open);
    const closedResult = current(closed);
    const loading = (!openResult && open.waiting) || (!closedResult && closed?.waiting === true);
    return {
      openIssues: openResult?.entries ?? empty,
      closedSpecs: closedResult?.entries ?? empty,
      loading,
      refreshing: !loading && (open.waiting || closed?.waiting === true),
      error: openResult?.errors[0] ?? closedResult?.errors[0] ?? null,
      truncated: openResult?.truncated === true || closedResult?.truncated === true,
      revision: get(revisionAtom) + get(issueListRefreshRevisionAtom),
    };
  });
}

export const projectsIssuesSweepAtom = projectsIssuesAtom(false);
const withClosedAtom = projectsIssuesAtom(true);

function catalogAtom(sweep: typeof projectsIssuesSweepAtom) {
  return Atom.make((get) => {
    const { openIssues, closedSpecs } = get(sweep);
    return collectSpecEntries(
      [...openIssues, ...closedSpecs],
      get(environmentProjects.projectsAtom),
    );
  });
}

export const specsCatalogAtom = catalogAtom(withClosedAtom);
export const openSpecsCatalogAtom = catalogAtom(projectsIssuesSweepAtom);

export function useProjectsIssuesSweep({ includeClosed = false } = {}) {
  const sweep = useAtomValue(includeClosed ? withClosedAtom : projectsIssuesSweepAtom);
  const specs = useAtomValue(includeClosed ? specsCatalogAtom : openSpecsCatalogAtom);
  return { ...sweep, specs, refresh: refreshProjectsIssuesSweep };
}
