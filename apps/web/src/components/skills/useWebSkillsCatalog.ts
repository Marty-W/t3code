import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { pickNewSkillProject } from "@t3tools/client-runtime/skills/authoring";
import {
  buildSkillDiscoveryTargets,
  buildSkillsCatalog,
  discoverWorkspaceSkills,
} from "@t3tools/client-runtime/skills/catalog";
import type {
  DiscoveredWorkspaceSkill,
  SkillWorktreeRoot,
} from "@t3tools/client-runtime/skills/types";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentId,
  OrchestrationProjectShell,
  OrchestrationV2ShellSnapshot,
  ServerConfig,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useContext, useEffect, useEffectEvent, useState } from "react";

import { environmentProjects } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { environmentSnapshotAtom } from "~/state/shell";
import { createWebSkillWorkspaceIo } from "./skillWorkspaceIo";

const noConfig = Atom.make<ServerConfig | null>(null);
const noProjects = Atom.make<readonly OrchestrationProjectShell[]>([]);
const noSnapshot = Atom.make<OrchestrationV2ShellSnapshot | null>(null);

interface DiscoveryState {
  readonly scope: string;
  readonly revision: number;
  readonly skills: readonly DiscoveredWorkspaceSkill[];
  readonly error: string | null;
}

function collectWorktreeRoots(
  snapshot: OrchestrationV2ShellSnapshot | null,
): readonly SkillWorktreeRoot[] {
  const seen = new Set<string>();
  const result: SkillWorktreeRoot[] = [];
  for (const thread of snapshot?.threads ?? []) {
    if (!thread.worktreePath) continue;
    const key = `${thread.projectId}:${thread.worktreePath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ projectId: thread.projectId, cwd: thread.worktreePath });
  }
  return result;
}

export function useWebSkillsCatalog(environmentId: EnvironmentId | null) {
  const registry = useContext(RegistryContext);
  const config = useAtomValue(
    environmentId === null ? noConfig : serverEnvironment.configValueAtom(environmentId),
  );
  const shells = useAtomValue(
    environmentId === null
      ? noProjects
      : environmentProjects.environmentProjectsAtom(environmentId),
  );
  const snapshot = useAtomValue(
    environmentId === null ? noSnapshot : environmentSnapshotAtom(environmentId),
  );

  const projects = shells.filter(
    (project) => !isScratchProject(project, config?.scratchWorkspaceRoot),
  );
  const worktrees = collectWorktreeRoots(snapshot);
  const providers = config?.providers ?? [];

  const [revision, setRevision] = useState(0);
  const [discovery, setDiscovery] = useState<DiscoveryState | null>(null);
  const scope = JSON.stringify([environmentId, buildSkillDiscoveryTargets(projects)]);
  const current = discovery?.scope === scope ? discovery : null;
  const catalog = buildSkillsCatalog({
    projects,
    providers,
    discovered: current?.skills ?? [],
    worktrees,
  });

  const refreshProviderCatalogs = useEffectEvent(
    (id: EnvironmentId, fresh: boolean, signal: AbortSignal) => {
      if (!config) return Promise.resolve();
      const cwd = pickNewSkillProject(projects)?.workspaceRoot ?? config.cwd;
      const targets = providers.filter(
        (provider) =>
          provider.enabled !== false &&
          (fresh ||
            (provider.catalogDigest !== undefined &&
              provider.loadedCatalogDigest !== provider.catalogDigest)),
      );
      if (targets.length === 0) return Promise.resolve();
      return Promise.all(
        targets.map((provider) =>
          runAtomCommand(
            registry,
            serverEnvironment.refreshProviders,
            {
              environmentId: id,
              input: {
                instanceId: provider.instanceId,
                cwd,
                ...(fresh ? { fresh: true } : {}),
              },
            },
            { signal, reportFailure: false },
          ).catch(() => undefined),
        ),
      );
    },
  );

  const discover = useEffectEvent((id: EnvironmentId, signal: AbortSignal) =>
    discoverWorkspaceSkills(projects, createWebSkillWorkspaceIo(registry, id), { signal }),
  );

  const ready = config !== null;
  const staleProviderKey = JSON.stringify(
    providers
      .filter(
        (provider) =>
          provider.enabled !== false &&
          provider.catalogDigest !== undefined &&
          provider.loadedCatalogDigest !== provider.catalogDigest,
      )
      .map((provider) => [provider.instanceId, provider.catalogDigest]),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Hydrate on-demand provider skill catalogs when only digests are loaded or when the user refreshes.
  useEffect(() => {
    if (!ready || environmentId === null) return;
    if (revision === 0 && staleProviderKey === "[]") return;
    const controller = new AbortController();
    void refreshProviderCatalogs(environmentId, revision > 0, controller.signal);
    return () => controller.abort();
  }, [environmentId, staleProviderKey, revision, ready]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Rescan workspace skill directories on project changes or refresh.
  useEffect(() => {
    if (!ready || environmentId === null) return;
    const controller = new AbortController();
    void discover(environmentId, controller.signal).then(
      (skills) => {
        if (!controller.signal.aborted) {
          setDiscovery({ scope, revision, skills, error: null });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setDiscovery((previous) => ({
            scope,
            revision,
            skills: previous?.scope === scope ? previous.skills : [],
            error: error instanceof Error ? error.message : String(error),
          }));
        }
      },
    );
    return () => controller.abort();
  }, [environmentId, scope, revision, ready]);

  return {
    ...catalog,
    projects,
    providers,
    isLoading: environmentId !== null && ready && current === null,
    isRefreshing: current !== null && current.revision !== revision,
    error: current?.error ?? null,
    refresh: () => setRevision((value) => value + 1),
  };
}
