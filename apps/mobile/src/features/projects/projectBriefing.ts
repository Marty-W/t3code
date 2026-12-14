import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  CommandId,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  MessageId,
  ThreadId,
  type ServerConfig,
  type T3ProjectFile,
  type ThreadEnvMode,
} from "@t3tools/contracts";
import { resolveNewThreadEnvMode, resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import type { TurnCommandMetadata } from "../../lib/commandMetadata";
import {
  buildModelOptions,
  isModelSelectionUnavailable,
  resolveDefaultableModelSelection,
  resolveNewTaskModelSelection,
  serverConfigForCwd,
} from "../../lib/modelOptions";
import type { QueuedThreadMessage } from "../../state/thread-outbox";
import { resolveNewThreadRuntimeMode } from "../threads/thread-settings-options";
import { buildProjectBriefingPrompt } from "./projectBriefingPrompt";

export function buildProjectBriefingMessage(input: {
  readonly project: EnvironmentProject;
  readonly serverConfig: ServerConfig | null;
  readonly metadata: TurnCommandMetadata;
  readonly projectFile?: T3ProjectFile | null;
  readonly workspaceMode?: ThreadEnvMode;
  readonly startFromOrigin?: boolean;
  readonly projectHasThreads?: boolean;
  readonly openSpecCount?: number | null;
  readonly triageCount?: number | null;
}): QueuedThreadMessage | null {
  const { project, metadata } = input;
  const config = serverConfigForCwd(input.serverConfig, project.workspaceRoot);
  if (!config) return null;
  const projectSettings = resolveProjectSettings(
    config.settings,
    project.id,
    project,
    input.projectFile ?? null,
  );
  const { settings } = projectSettings;
  const projectDefaultSelection = resolveDefaultableModelSelection(
    config,
    settings.defaultModelSelection,
    project.id,
  );
  const defaultSelection = resolveNewTaskModelSelection({
    draftSelection: null,
    stickySelection: null,
    projectDefaultSelection,
    modelOptions: buildModelOptions(config, projectDefaultSelection, undefined, project.id),
  });
  const { selection: modelSelection } = resolveNewThreadModelSelection({
    defaultSelection,
    fallbackSelection: config.settings.fallbackModelSelection,
    providers: config.providers,
    settings: config.settings,
    projectId: project.id,
    now: Date.parse(metadata.createdAt),
  });
  if (!modelSelection || isModelSelectionUnavailable(config, modelSelection, project.id))
    return null;

  const workspaceMode =
    input.workspaceMode ??
    resolveNewThreadEnvMode({
      projectSettings,
      workspaceRoot: project.workspaceRoot,
      newProjectsRoot: config.newProjectsRoot,
      projectHasThreads: input.projectHasThreads ?? true,
    });
  return {
    environmentId: project.environmentId,
    threadId: ThreadId.make(metadata.threadId),
    messageId: MessageId.make(metadata.messageId),
    commandId: CommandId.make(metadata.commandId),
    createdAt: metadata.createdAt,
    text: buildProjectBriefingPrompt(input),
    attachments: [],
    modelSelection,
    runtimeMode: resolveNewThreadRuntimeMode(
      undefined,
      settings.defaultRuntimeMode,
      config.managedPolicy,
    ),
    interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
    creation: {
      projectId: project.id,
      projectTitle: project.title,
      projectCwd: project.workspaceRoot,
      workspaceMode,
      branch: null,
      worktreePath: null,
      ...(workspaceMode === "worktree"
        ? {
            startsFromRepositoryDefaults: true,
            ...((input.startFromOrigin ?? settings.newWorktreesStartFromOrigin)
              ? { startFromOrigin: true }
              : {}),
          }
        : {}),
    },
  };
}
