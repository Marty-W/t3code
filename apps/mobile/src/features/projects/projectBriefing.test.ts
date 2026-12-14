import {
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_SERVER_SETTINGS,
  ProviderInstanceId,
  type ServerConfig,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  decodeQueuedThreadMessage,
  encodeQueuedThreadMessage,
  isQueuedThreadCreationSendable,
} from "../../state/thread-outbox-model";
import { buildProjectBriefingMessage } from "./projectBriefing";
import { makeProject } from "./projectTestFixtures";

const metadata = {
  threadId: "briefing",
  messageId: "prompt",
  commandId: "launch",
  createdAt: "2026-03-01T10:00:00.000Z",
};
const instanceId = ProviderInstanceId.make("codex");
const serverConfig = {
  settings: { ...DEFAULT_SERVER_SETTINGS, defaultRuntimeMode: "approval-required" },
  providers: [
    {
      instanceId,
      driver: "codex",
      enabled: true,
      installed: true,
      auth: { status: "authenticated" },
      models: [
        { slug: "general", name: "General", isDefault: true, isCustom: false, capabilities: null },
        { slug: "specialist", name: "Specialist", isCustom: false, capabilities: null },
      ],
    },
  ],
} as unknown as ServerConfig;

describe("project briefing", () => {
  it("persists a sendable thread creation with the project's model and repository defaults", () => {
    const project = makeProject("API", {
      defaultModelSelection: { instanceId, model: "specialist" },
      defaultThreadEnvMode: "worktree",
    });
    const message = buildProjectBriefingMessage({
      project,
      serverConfig,
      metadata,
      openSpecCount: 2,
      triageCount: 4,
    });
    expect(message).not.toBeNull();
    const queued = decodeQueuedThreadMessage(encodeQueuedThreadMessage(message!));
    expect(isQueuedThreadCreationSendable(queued)).toBe(true);
    expect(queued).toMatchObject({
      ...metadata,
      environmentId: "local",
      attachments: [],
      modelSelection: { instanceId, model: "specialist" },
      runtimeMode: "approval-required",
      interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
      creation: {
        projectId: "api",
        projectTitle: "API",
        projectCwd: "/src/API",
        workspaceMode: "worktree",
        branch: null,
        worktreePath: null,
      },
    });
    expect(queued.text).toContain("Open specs (2) and triage issues (4)");
  });

  it("falls back to the provider default for a project without an explicit model", () => {
    const message = buildProjectBriefingMessage({
      project: makeProject("API"),
      serverConfig,
      metadata,
    });
    expect(message).toMatchObject({
      modelSelection: { instanceId, model: "general" },
      creation: { workspaceMode: "local" },
    });
  });

  it("inherits environment and t3.json worktree defaults and startFromOrigin", () => {
    const project = makeProject("API");
    const envWorktreeConfig = {
      ...serverConfig,
      settings: {
        ...serverConfig.settings,
        defaultThreadEnvMode: "worktree",
        newWorktreesStartFromOrigin: true,
      },
    } as unknown as ServerConfig;
    expect(
      buildProjectBriefingMessage({ project, serverConfig: envWorktreeConfig, metadata })?.creation,
    ).toMatchObject({
      workspaceMode: "worktree",
      startsFromRepositoryDefaults: true,
      startFromOrigin: true,
    });
    expect(
      buildProjectBriefingMessage({
        project,
        serverConfig: {
          ...serverConfig,
          settings: { ...serverConfig.settings, newWorktreesStartFromOrigin: true },
        } as unknown as ServerConfig,
        projectFile: {
          defaultThreadEnvMode: "worktree",
        },
        metadata,
      })?.creation,
    ).toMatchObject({
      workspaceMode: "worktree",
      startsFromRepositoryDefaults: true,
      startFromOrigin: true,
    });
  });

  it("does not queue a stale project selection when no provider is selectable", () => {
    const project = makeProject("API", {
      defaultModelSelection: { instanceId, model: "specialist" },
    });
    expect(
      buildProjectBriefingMessage({
        project,
        serverConfig: { ...serverConfig, providers: [] },
        metadata,
      }),
    ).toBeNull();
  });
});
