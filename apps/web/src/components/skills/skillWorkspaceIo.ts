import type { SkillWorkspaceIo } from "@t3tools/client-runtime/skills/types";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import type { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";

import { projectEnvironment } from "~/state/projects";
import { formatEnvironmentQueryError } from "~/state/query";

async function query<A, E>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  signal?: AbortSignal,
): Promise<A> {
  const result = await executeAtomQuery(registry, atom, {
    signal,
    refresh: true,
    reportFailure: false,
    reportDefect: false,
  });
  if (result._tag === "Failure") {
    throw new Error(formatEnvironmentQueryError(result.cause));
  }
  return result.value;
}

export function createWebSkillWorkspaceIo(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
): SkillWorkspaceIo {
  return {
    listEntries: (input, signal) =>
      query(registry, projectEnvironment.listEntries({ environmentId, input }), signal),
    readFile: (input, signal) =>
      query(registry, projectEnvironment.readFile({ environmentId, input }), signal),
  };
}
