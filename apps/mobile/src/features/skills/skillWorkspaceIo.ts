import type { SkillWorkspaceIo } from "@t3tools/client-runtime/skills/types";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import type { AsyncResult, Atom } from "effect/reactivity";
import { appAtomRegistry } from "../../state/atom-registry";
import { projectEnvironment } from "../../state/projects";
import { formatEnvironmentQueryError } from "../../state/query";

async function query<A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>, signal?: AbortSignal) {
  const result = await executeAtomQuery(appAtomRegistry, atom, {
    signal,
    refresh: true,
    reportFailure: false,
    reportDefect: false,
  });
  if (result._tag === "Failure") throw new Error(formatEnvironmentQueryError(result.cause));
  return result.value;
}

export function createMobileSkillWorkspaceIo(environmentId: EnvironmentId): SkillWorkspaceIo {
  return {
    listEntries: (input, signal) =>
      query(projectEnvironment.listEntries({ environmentId, input }), signal),
    readFile: (input, signal) =>
      query(projectEnvironment.readFile({ environmentId, input }), signal),
  };
}
