import { useAtomValue } from "@effect/atom-react";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import type { EnvironmentId, OrchestrationProjectShell, ServerConfig } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { environmentProjects } from "../../state/projects";
import { serverEnvironment } from "../../state/server";
import {
  buildSkillDiscoveryTargets,
  buildSkillsCatalog,
  discoverWorkspaceSkills,
} from "./skillsCatalog";
import type { DiscoveredWorkspaceSkill } from "./skillTypes";
import { createMobileSkillWorkspaceIo } from "./skillWorkspaceIo";

const noConfig = Atom.make<ServerConfig | null>(null);
const noProjects = Atom.make<readonly OrchestrationProjectShell[]>([]);

interface Discovery {
  readonly scope: string;
  readonly revision: number;
  readonly skills: readonly DiscoveredWorkspaceSkill[];
  readonly error: string | null;
}

export function useSkillsCatalog(environmentId: EnvironmentId | null) {
  const config = useAtomValue(
    environmentId === null ? noConfig : serverEnvironment.configValueAtom(environmentId),
  );
  const shells = useAtomValue(
    environmentId === null
      ? noProjects
      : environmentProjects.environmentProjectsAtom(environmentId),
  );
  const projects = useMemo(
    () => shells.filter((project) => !isScratchProject(project, config?.scratchWorkspaceRoot)),
    [shells, config?.scratchWorkspaceRoot],
  );
  const providers = config?.providers ?? [];
  const [revision, setRevision] = useState(0);
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  const scope = JSON.stringify([environmentId, buildSkillDiscoveryTargets(projects)]);
  const current = discovery?.scope === scope ? discovery : null;
  const catalog = useMemo(
    () =>
      buildSkillsCatalog({
        projects,
        providers,
        discovered: current?.skills ?? [],
      }),
    [projects, providers, current?.skills],
  );

  const discover = useEffectEvent((id: EnvironmentId, signal: AbortSignal) => {
    const providerCatalog = current ? buildSkillsCatalog({ projects, providers }) : catalog;
    const coveredNames = new Set(
      providerCatalog.items
        .filter((item) => item.description)
        .map((item) => (item.origin === "repo-local" ? item.id : item.name.trim().toLowerCase())),
    );
    return discoverWorkspaceSkills(projects, createMobileSkillWorkspaceIo(id), {
      signal,
      coveredNames,
    });
  });
  const ready = config !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Rescan workspace directories on project changes or refresh, not on provider health updates.
  useEffect(() => {
    if (!ready || environmentId === null) return;
    const controller = new AbortController();
    void discover(environmentId, controller.signal).then(
      (skills) => {
        if (!controller.signal.aborted) setDiscovery({ scope, revision, skills, error: null });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setDiscovery((previous) => ({
            scope,
            revision,
            skills: previous?.scope === scope ? previous.skills : [],
            error: error instanceof Error ? error.message : String(error),
          }));
      },
    );
    return () => controller.abort();
  }, [environmentId, scope, revision, ready]);

  return {
    ...catalog,
    isLoading: environmentId !== null && current === null,
    isRefreshing: current !== null && current.revision !== revision,
    error: current?.error ?? null,
    refresh: () => setRevision((value) => value + 1),
  };
}
