import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  buildSkillsCatalog,
  discoverWorkspaceSkills,
} from "@t3tools/client-runtime/skills/catalog";
import { skillParamsKey } from "@t3tools/client-runtime/skills/params";
import { clearSkillReviewQueue } from "@t3tools/client-runtime/skills/tweak-store";
import type {
  SkillCatalogProject,
  SkillCatalogProvider,
  SkillWorkspaceIo,
} from "@t3tools/client-runtime/skills/types";
import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import {
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  type AgentToolsList,
  type ProjectListEntriesResult,
  type ReviewDiffFileContentsResult,
  type ReviewDiffPreviewResult,
  type ServerConfig,
  type ServerProvider,
  type ServerProviderSkill,
  type ThreadToolOverrides,
  type VcsStatusResult,
} from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { renderSkillInlineMarkdownChildren } from "~/components/chat/SkillInlineText";
import {
  ComposerContextActionsContext,
  type ComposerContextActions,
} from "~/components/composerContextActions";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "~/components/ComposerPromptEditorTiptap";
import { PortalContainerContext } from "~/components/ui/portal-container";
import { ToastProvider } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { reviewEnvironment } from "~/state/review";
import { serverEnvironment } from "~/state/server";
import { vcsEnvironment } from "~/state/vcs";
import { render } from "../../../test/render";
import { SkillInspectModalHost, type SkillInspectModalCatalogData } from "./SkillInspectModal";
import { openSkillInspectModal, resolveSkillQueueKey } from "./skillInspectModalStore";
import { ThreadSkillsPanel } from "./ThreadSkillsPanel";

const ENV_ID = EnvironmentId.make("env-thread-skills");
const THREAD_ID = ThreadId.make("thread-skills-1");
const THREAD_REF = scopeThreadRef(ENV_ID, THREAD_ID);
const THREAD_KEY = scopedThreadKey(THREAD_REF);
const AGENTS_PROJECT_ID = ProjectId.make("project-agents");
const REPO_PROJECT_ID = ProjectId.make("project-repo");
const CLAUDE_ID = ProviderInstanceId.make("claudeAgent");
const CURSOR_ID = ProviderInstanceId.make("cursor");

const ALPHA_MD = [
  "---",
  "name: alpha-core",
  "description: Core skill for verifying alpha workflows.",
  "---",
  "",
  "# Alpha Core",
  "",
  "Introductory instructions for alpha-core.",
  "",
  "## Setup",
  "",
  "Install dependencies and prepare the workspace carefully before running.",
  "",
  "## Verification",
  "",
  "Run the focused verification suite.",
].join("\n");

const BETA_MD = [
  "---",
  "name: beta-pstack",
  "description: Upstream pstack skill for typed reviews.",
  "disable-model-invocation: true",
  "---",
  "",
  "# Beta Pstack",
  "",
  "## Checklist",
  "",
  "Follow every upstream pstack rule.",
].join("\n");

const GAMMA_MD = [
  "---",
  "name: gamma-repo",
  "description: Repo-local helper for app builds.",
  "---",
  "",
  "# Gamma Repo",
  "",
  "## Build",
  "",
  "Run build in app repo.",
].join("\n");

const FILES: Readonly<Record<string, string>> = {
  "/home/martin/agents::skills/core/alpha-core/SKILL.md": ALPHA_MD,
  "/home/martin/agents::t3-pstack/plugins/pstack/skills/beta-pstack/SKILL.md": BETA_MD,
  "/home/martin/repos/app::.agents/skills/gamma-repo/SKILL.md": GAMMA_MD,
};

const DIRS: Readonly<Record<string, ProjectListEntriesResult["entries"]>> = {
  "/home/martin/agents::skills/core": [{ path: "skills/core/alpha-core", kind: "directory" }],
  "/home/martin/agents::skills/core/alpha-core": [
    { path: "skills/core/alpha-core/SKILL.md", kind: "file" },
  ],
  "/home/martin/agents::t3-pstack/plugins/pstack/skills": [
    { path: "t3-pstack/plugins/pstack/skills/beta-pstack", kind: "directory" },
  ],
  "/home/martin/agents::t3-pstack/plugins/pstack/skills/beta-pstack": [
    { path: "t3-pstack/plugins/pstack/skills/beta-pstack/SKILL.md", kind: "file" },
  ],
  "/home/martin/repos/app::.agents/skills": [
    { path: ".agents/skills/gamma-repo", kind: "directory" },
  ],
  "/home/martin/repos/app::.agents/skills/gamma-repo": [
    { path: ".agents/skills/gamma-repo/SKILL.md", kind: "file" },
  ],
};

function makeProjects(): readonly SkillCatalogProject[] {
  return [
    {
      id: AGENTS_PROJECT_ID,
      title: "agents",
      workspaceRoot: "/home/martin/agents",
      trackedFolders: [],
      archivedAt: null,
    },
    {
      id: REPO_PROJECT_ID,
      title: "app",
      workspaceRoot: "/home/martin/repos/app",
      trackedFolders: [],
      archivedAt: null,
    },
  ];
}

const PROVIDER_SKILLS: readonly ServerProviderSkill[] = [
  {
    name: "alpha-core",
    path: "/home/martin/agents/skills/core/alpha-core/SKILL.md",
    description: "Core skill for verifying alpha workflows.",
    enabled: true,
    userInvocationOnly: false,
  },
  {
    name: "pstack:beta-pstack",
    path: "/home/martin/agents/t3-pstack/plugins/pstack/skills/beta-pstack/SKILL.md",
    description: "Upstream pstack skill for typed reviews.",
    enabled: true,
    userInvocationOnly: true,
  },
  {
    name: "gamma-repo",
    path: "/home/martin/repos/app/.agents/skills/gamma-repo/SKILL.md",
    description: "Repo-local helper for app builds.",
    enabled: true,
    userInvocationOnly: false,
  },
];

function makeProviders(): readonly (SkillCatalogProvider &
  Pick<ServerProvider, "instanceId" | "displayName">)[] {
  return [
    {
      instanceId: CLAUDE_ID,
      displayName: "Claude",
      enabled: true,
      skills: [...PROVIDER_SKILLS],
    },
    {
      instanceId: CURSOR_ID,
      displayName: "Cursor",
      enabled: true,
      skills: [...PROVIDER_SKILLS],
    },
  ];
}

function makeServerConfig(): ServerConfig {
  return {
    cwd: "/home/martin/agents",
    scratchWorkspaceRoot: "/tmp/scratch",
    environment: {
      environmentId: ENV_ID,
      label: "Local",
      platform: { os: "linux", arch: "x64" },
      capabilities: {
        issues: false,
        browserPreview: false,
      },
    },
    auth: { required: false, scopes: [] },
    providers: [],
    keybindings: [],
    issues: [],
    availableEditors: [],
    settings: {
      mcpServers: {},
      disabledSkills: [],
      projectSettingsOverrides: {},
    },
  } as unknown as ServerConfig;
}

function makeIo(): SkillWorkspaceIo {
  return {
    listEntries: async (input) => ({
      entries: DIRS[`${input.cwd}::${input.directoryPath ?? ""}`] ?? [],
      truncated: false,
    }),
    readFile: async (input) => {
      const contents = FILES[`${input.cwd}::${input.relativePath}`];
      if (contents === undefined) {
        if (input.allowMissing) {
          return {
            relativePath: input.relativePath,
            contents: "",
            byteLength: 0,
            truncated: false,
            isBinary: false,
            missing: true,
          };
        }
        throw new Error(`Missing test file: ${input.cwd}::${input.relativePath}`);
      }
      return {
        relativePath: input.relativePath,
        contents,
        byteLength: contents.length,
        truncated: false,
        isBinary: false,
        missing: false,
      };
    },
  };
}

async function setup(options?: {
  readonly transcriptItems?: readonly ThreadStructureTurnItem[];
  readonly initialDraft?: string;
}) {
  const transcriptEntries = (options?.transcriptItems ?? []).map((item) => ({ item }));
  const setToolOverridesCalls: Array<{
    readonly environmentId: EnvironmentId;
    readonly input: {
      readonly threadId: ThreadId;
      readonly toolOverrides: ThreadToolOverrides;
    };
  }> = [];

  const loadThreadTranscript = vi.fn(async () => AsyncResult.success({ items: transcriptEntries }));
  const saveToolOverrides = vi.fn(
    async (payload: {
      readonly environmentId: EnvironmentId;
      readonly input: {
        readonly threadId: ThreadId;
        readonly toolOverrides: ThreadToolOverrides;
      };
    }) => {
      setToolOverridesCalls.push(payload);
      return AsyncResult.success(undefined);
    },
  );

  const drafts = useComposerDraftStore.getState();
  drafts.clearComposerContent(THREAD_REF);
  if (options?.initialDraft) {
    drafts.setPrompt(THREAD_REF, options.initialDraft);
  }

  const io = makeIo();
  const projects = makeProjects();
  const providers = makeProviders();
  const discovered = await discoverWorkspaceSkills(projects, io);
  const built = buildSkillsCatalog({ projects, providers, discovered });
  const catalog: SkillInspectModalCatalogData = {
    ...built,
    projects,
    providers,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  };

  const toolsList: AgentToolsList = {
    mcpServers: [],
    skills: [
      {
        name: "alpha-core",
        providers: [CLAUDE_ID, CURSOR_ID],
        settingsEnabled: true,
        enabled: true,
      },
      {
        name: "pstack:beta-pstack",
        providers: [CLAUDE_ID, CURSOR_ID],
        settingsEnabled: true,
        enabled: false,
      },
      {
        name: "gamma-repo",
        providers: [CLAUDE_ID, CURSOR_ID],
        settingsEnabled: true,
        enabled: true,
      },
    ],
  } as unknown as AgentToolsList;

  const workingTreeDiff: ReviewDiffPreviewResult = {
    sources: [
      {
        kind: "working-tree",
        diffHash: "working-tree-hash",
        baseRef: "HEAD",
        headRef: "WORKTREE",
        truncated: false,
        files: [
          {
            path: "skills/core/alpha-core/SKILL.md",
            additions: 1,
            deletions: 1,
            changeType: "change",
          },
          {
            path: "unrelated/other.md",
            additions: 5,
            deletions: 0,
            changeType: "change",
          },
        ],
      },
    ],
  } as unknown as ReviewDiffPreviewResult;

  const branchDiff: ReviewDiffPreviewResult = {
    sources: [
      {
        kind: "branch-range",
        diffHash: "branch-range-hash",
        baseRef: "main",
        headRef: "HEAD",
        truncated: false,
        files: [],
      },
    ],
  } as unknown as ReviewDiffPreviewResult;

  const registry = AtomRegistry.make({
    initialValues: [
      Atom.initialValue(serverEnvironment.configValueAtom(ENV_ID), makeServerConfig()),
      Atom.initialValue(
        serverEnvironment.toolsList({
          environmentId: ENV_ID,
          input: { projectId: REPO_PROJECT_ID, threadId: THREAD_ID },
        }),
        AsyncResult.success(toolsList),
      ),
      Atom.initialValue(
        vcsEnvironment.status({
          environmentId: ENV_ID,
          input: { cwd: "/home/martin/agents", includeRemote: false, omitWorkingTreeFiles: true },
        }),
        AsyncResult.success({
          workingTree: { rootPath: "/home/martin/agents" },
        } as unknown as VcsStatusResult),
      ),
      Atom.initialValue(
        reviewEnvironment.diffPreview({
          environmentId: ENV_ID,
          input: {
            cwd: "/home/martin/agents",
            sourceKind: "working-tree",
            metadataOnly: true,
          },
        }),
        AsyncResult.success(workingTreeDiff),
      ),
      Atom.initialValue(
        reviewEnvironment.diffPreview({
          environmentId: ENV_ID,
          input: {
            cwd: "/home/martin/agents",
            sourceKind: "branch-range",
            metadataOnly: true,
          },
        }),
        AsyncResult.success(branchDiff),
      ),
    ],
  });

  for (const skillId of [
    "core:alpha-core",
    "t3-pstack:beta-pstack",
    `repo-local:${REPO_PROJECT_ID}:gamma-repo`,
  ]) {
    clearSkillReviewQueue(registry, skillParamsKey({ environmentId: ENV_ID, skillId }));
  }

  const loadDiffFileContents = vi.fn(async () =>
    AsyncResult.success({
      oldContents: "# Alpha Core\n\nOld workflow guidance.\n",
      newContents: "# Alpha Core\n\nUpdated workflow guidance.\n",
      isBinary: false,
      oldBytes: 38,
      newBytes: 42,
    } as ReviewDiffFileContentsResult),
  );

  return {
    registry,
    io,
    catalog,
    loadDiffFileContents,
    loadThreadTranscript,
    saveToolOverrides,
    setToolOverridesCalls,
  };
}

describe("ThreadSkillsPanel and SkillInspectModal", () => {
  it("lists skills invoked in live turns and fetched transcript above All skills and supports search", async () => {
    const transcriptReadItem = {
      type: "dynamic_tool",
      toolName: "read_file",
      input: { path: "/home/martin/agents/t3-pstack/plugins/pstack/skills/beta-pstack/SKILL.md" },
    } as unknown as ThreadStructureTurnItem;
    const liveUserItem = {
      type: "user_message",
      text: "Please run $alpha-core on this diff.",
    } as unknown as ThreadStructureTurnItem;

    const { registry, io, catalog, loadThreadTranscript, saveToolOverrides } = await setup({
      transcriptItems: [transcriptReadItem],
    });

    await using screen = await render(
      <RegistryContext value={registry}>
        <PortalContainerContext value={document.body}>
          <ToastProvider>
            <div className="flex h-[680px] w-[380px]">
              <ThreadSkillsPanel
                environmentId={ENV_ID}
                threadRef={THREAD_REF}
                projectId={REPO_PROJECT_ID}
                threadCwd="/home/martin/repos/app"
                providerId={CLAUDE_ID}
                driverKind={ProviderDriverKind.make("claudeAgent")}
                toolOverrides={undefined}
                turnItems={[liveUserItem]}
                composerDraftTarget={THREAD_REF}
                canOperate
                canReadFiles
                catalog={catalog}
                io={io}
                loadThreadTranscript={loadThreadTranscript}
                saveToolOverrides={saveToolOverrides}
              />
            </div>
          </ToastProvider>
        </PortalContainerContext>
      </RegistryContext>,
    );

    const invokedSection = screen.container.querySelector('[data-thread-skills-section="invoked"]');
    const allSection = screen.container.querySelector('[data-thread-skills-section="all"]');
    expect(invokedSection).not.toBeNull();
    expect(allSection).not.toBeNull();

    await vi.waitFor(() => {
      expect(
        invokedSection?.querySelector('[data-thread-skill-row="core:alpha-core"]'),
      ).not.toBeNull();
      expect(
        invokedSection?.querySelector('[data-thread-skill-row="t3-pstack:beta-pstack"]'),
      ).not.toBeNull();
      expect(
        allSection?.querySelector(
          `[data-thread-skill-row="repo-local:${REPO_PROJECT_ID}:gamma-repo"]`,
        ),
      ).not.toBeNull();
    });

    await userEvent.fill(screen.getByRole("searchbox", { name: "Search skills" }), "gamma");
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector('[data-thread-skill-row="core:alpha-core"]'),
      ).toBeNull();
      expect(
        screen.container.querySelector(
          `[data-thread-skill-row="repo-local:${REPO_PROJECT_ID}:gamma-repo"]`,
        ),
      ).not.toBeNull();
    });
  });

  it("renders per-thread mute/enable switches when provider enforces overrides and shows a muted note otherwise", async () => {
    const {
      registry,
      io,
      catalog,
      loadThreadTranscript,
      saveToolOverrides,
      setToolOverridesCalls,
    } = await setup();

    await using screen = await render(
      <RegistryContext value={registry}>
        <PortalContainerContext value={document.body}>
          <ToastProvider>
            <div className="flex h-[680px] w-[380px]">
              <ThreadSkillsPanel
                environmentId={ENV_ID}
                threadRef={THREAD_REF}
                projectId={REPO_PROJECT_ID}
                threadCwd="/home/martin/repos/app"
                providerId={CLAUDE_ID}
                driverKind={ProviderDriverKind.make("claudeAgent")}
                toolOverrides={{ skills: { "pstack:beta-pstack": false } }}
                turnItems={[]}
                composerDraftTarget={THREAD_REF}
                canOperate
                canReadFiles
                catalog={catalog}
                io={io}
                loadThreadTranscript={loadThreadTranscript}
                saveToolOverrides={saveToolOverrides}
              />
            </div>
          </ToastProvider>
        </PortalContainerContext>
      </RegistryContext>,
    );

    const alphaSwitch = screen.getByRole("switch", {
      name: "Enable alpha-core for this thread",
    });
    const betaSwitch = screen.getByRole("switch", {
      name: "Enable beta-pstack for this thread",
    });
    await expect.element(alphaSwitch).toHaveAttribute("aria-checked", "true");
    await expect.element(betaSwitch).toHaveAttribute("aria-checked", "false");

    await userEvent.click(alphaSwitch);

    await vi.waitFor(() => {
      expect(setToolOverridesCalls).toHaveLength(1);
    });
    expect(setToolOverridesCalls[0]).toEqual({
      environmentId: ENV_ID,
      input: {
        threadId: THREAD_ID,
        toolOverrides: {
          skills: {
            "pstack:beta-pstack": false,
            "alpha-core": false,
          },
        },
      },
    });
    await expect.element(alphaSwitch).toHaveAttribute("aria-checked", "false");

    await screen.rerender(
      <RegistryContext value={registry}>
        <PortalContainerContext value={document.body}>
          <ToastProvider>
            <div className="flex h-[680px] w-[380px]">
              <ThreadSkillsPanel
                environmentId={ENV_ID}
                threadRef={THREAD_REF}
                projectId={REPO_PROJECT_ID}
                threadCwd="/home/martin/repos/app"
                providerId={CURSOR_ID}
                driverKind={ProviderDriverKind.make("cursor")}
                toolOverrides={undefined}
                turnItems={[]}
                composerDraftTarget={THREAD_REF}
                canOperate
                canReadFiles
                catalog={catalog}
                io={io}
                loadThreadTranscript={loadThreadTranscript}
                saveToolOverrides={saveToolOverrides}
              />
            </div>
          </ToastProvider>
        </PortalContainerContext>
      </RegistryContext>,
    );

    await expect
      .element(screen.getByText("This provider can’t mute skills for individual threads."))
      .toBeVisible();
    expect(screen.container.querySelectorAll('[role="switch"]')).toHaveLength(0);
  });

  it("inserts whole-skill and section quotes into the composer draft and opens Diff peek", async () => {
    const { registry, io, catalog, loadDiffFileContents, loadThreadTranscript, saveToolOverrides } =
      await setup({
        initialDraft: "Existing draft",
      });
    const onFocusComposer = vi.fn();

    await using screen = await render(
      <RegistryContext value={registry}>
        <PortalContainerContext value={document.body}>
          <ToastProvider>
            <div className="flex h-[680px] w-[380px]">
              <ThreadSkillsPanel
                environmentId={ENV_ID}
                threadRef={THREAD_REF}
                projectId={REPO_PROJECT_ID}
                threadCwd="/home/martin/repos/app"
                providerId={CLAUDE_ID}
                driverKind={ProviderDriverKind.make("claudeAgent")}
                toolOverrides={undefined}
                turnItems={[]}
                composerDraftTarget={THREAD_REF}
                canOperate
                canReadFiles
                onFocusComposer={onFocusComposer}
                catalog={catalog}
                io={io}
                loadDiffFileContents={loadDiffFileContents}
                loadThreadTranscript={loadThreadTranscript}
                saveToolOverrides={saveToolOverrides}
              />
            </div>
          </ToastProvider>
        </PortalContainerContext>
      </RegistryContext>,
    );

    await userEvent.click(screen.getByRole("button", { name: /^alpha-core/ }));
    await expect
      .element(screen.getByRole("button", { name: "Drop skill into composer" }))
      .toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Drop skill into composer" }));
    expect(useComposerDraftStore.getState().getComposerDraft(THREAD_REF)?.prompt).toBe(
      "Existing draft $alpha-core ",
    );
    await vi.waitFor(() => {
      expect(onFocusComposer).toHaveBeenCalledTimes(1);
    });

    const setupSection = screen.getByRole("button", { name: /^Setup/ });
    await expect.element(setupSection).toBeVisible();
    await userEvent.click(setupSection);
    const afterSectionQuote =
      useComposerDraftStore.getState().getComposerDraft(THREAD_REF)?.prompt ?? "";
    expect(afterSectionQuote).toContain("Existing draft $alpha-core");
    expect(afterSectionQuote).toContain(
      "In `alpha-core` (`skills/core/alpha-core/SKILL.md`, ## Setup):",
    );
    expect(afterSectionQuote).toContain(
      "> Install dependencies and prepare the workspace carefully before running.",
    );

    await userEvent.click(screen.getByRole("button", { name: "Diff" }));
    await expect.element(page.getByText("Skill diff · alpha-core")).toBeVisible();
    await expect.element(page.getByText("skills/core/alpha-core/SKILL.md")).toBeVisible();
    await expect.element(page.getByText("+Updated workflow guidance.")).toBeVisible();
    expect(page.getByText("unrelated/other.md").query()).toBeNull();

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(page.getByText("Skill diff · alpha-core").query()).toBeNull();
    });
  });

  it("opens SkillInspectModal from Right Panel Expand, chat $skill chip, and composer $skill chip, and restores composer focus, draft, and scroll position on Esc", async () => {
    const { registry, io, catalog, loadDiffFileContents, loadThreadTranscript, saveToolOverrides } =
      await setup({
        initialDraft: "Keep my draft intact",
      });

    function ActiveThreadHarness() {
      const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
      const editorRef = useRef<ComposerPromptEditorHandle | null>(null);
      const [draft, setDraft] = useState("Keep my draft intact");
      const [composerPrompt, setComposerPrompt] = useState("Run $alpha-core next");

      const focusComposer = () => {
        composerTextareaRef.current?.focus();
      };

      const composerActions: ComposerContextActions = {
        environmentId: ENV_ID,
        cwd: "/home/martin/repos/app",
        projectId: REPO_PROJECT_ID,
        expandImage: () => undefined,
        expandVideo: () => undefined,
        openFile: () => undefined,
        openMention: () => undefined,
        openSkill: (target) =>
          openSkillInspectModal({
            threadRef: THREAD_REF,
            skillName: target.name,
            skillPath: target.path,
            skillDescription: target.description,
          }),
        openPullRequest: () => undefined,
      };

      return (
        <RegistryContext value={registry}>
          <PortalContainerContext value={document.body}>
            <ToastProvider>
              <div className="flex h-[700px] w-[1100px]">
                <div className="flex min-w-0 flex-1 flex-col">
                  <div
                    data-testid="chat-timeline"
                    className="h-[260px] overflow-y-auto border-b border-border p-4"
                  >
                    <div className="h-[400px]">Earlier messages</div>
                    <p data-testid="chat-message-with-chip">
                      {renderSkillInlineMarkdownChildren(
                        "Inspect $alpha-core before shipping.",
                        PROVIDER_SKILLS,
                        THREAD_REF,
                        ENV_ID,
                      )}
                    </p>
                    <div className="h-[400px]">Later messages</div>
                  </div>
                  <div className="flex flex-col gap-2 p-3">
                    <textarea
                      ref={composerTextareaRef}
                      aria-label="Thread composer"
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                    />
                    <ComposerContextActionsContext value={composerActions}>
                      <div data-testid="rich-composer-host">
                        <ComposerPromptEditorTiptap
                          value={composerPrompt}
                          cursor={composerPrompt.length}
                          contextRecords={new Map()}
                          disabled={false}
                          onChange={(next) => setComposerPrompt(next)}
                          onPaste={() => undefined}
                          editorRef={editorRef}
                          skills={PROVIDER_SKILLS}
                          placeholder="Ask anything"
                        />
                      </div>
                    </ComposerContextActionsContext>
                  </div>
                </div>
                <div className="flex w-[360px] border-l border-border">
                  <ThreadSkillsPanel
                    environmentId={ENV_ID}
                    threadRef={THREAD_REF}
                    projectId={REPO_PROJECT_ID}
                    threadCwd="/home/martin/repos/app"
                    providerId={CLAUDE_ID}
                    driverKind={ProviderDriverKind.make("claudeAgent")}
                    toolOverrides={undefined}
                    turnItems={[]}
                    composerDraftTarget={THREAD_REF}
                    canOperate
                    canReadFiles
                    onFocusComposer={focusComposer}
                    catalog={catalog}
                    io={io}
                    loadDiffFileContents={loadDiffFileContents}
                    loadThreadTranscript={loadThreadTranscript}
                    saveToolOverrides={saveToolOverrides}
                  />
                </div>
              </div>
              <SkillInspectModalHost
                threadKey={THREAD_KEY}
                environmentId={ENV_ID}
                projectId={REPO_PROJECT_ID}
                threadCwd="/home/martin/repos/app"
                providerId={CLAUDE_ID}
                onFocusComposer={focusComposer}
                catalog={catalog}
                io={io}
                canReadFiles
                loadDiffFileContents={loadDiffFileContents}
              />
            </ToastProvider>
          </PortalContainerContext>
        </RegistryContext>
      );
    }

    await using screen = await render(<ActiveThreadHarness />);

    const timeline = screen.container.querySelector<HTMLDivElement>(
      '[data-testid="chat-timeline"]',
    )!;
    const composer = screen.container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Thread composer"]',
    )!;
    timeline.scrollTop = 240;
    expect(timeline.scrollTop).toBe(240);

    const expandButton = screen.container.querySelector<HTMLButtonElement>(
      '[data-thread-skill-expand="core:alpha-core"]',
    )!;
    await userEvent.click(expandButton);

    await expect
      .element(
        page.getByText("Install dependencies and prepare the workspace carefully before running."),
      )
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Edit" }));
    await expect.element(page.getByRole("textbox", { name: "Trigger description" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Read" }));
    await expect
      .element(
        page.getByText("Install dependencies and prepare the workspace carefully before running."),
      )
      .toBeVisible();

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(document.querySelector("[data-skill-inspect-modal]")).toBeNull();
    });
    expect(document.activeElement).toBe(composer);
    expect(composer.value).toBe("Keep my draft intact");
    expect(timeline.scrollTop).toBe(240);

    const chatChip = screen.container.querySelector<HTMLButtonElement>(
      '[data-testid="chat-message-with-chip"] [data-skill-chip]',
    )!;
    expect(chatChip).not.toBeNull();
    await userEvent.click(chatChip);

    await expect
      .element(
        page.getByText("Install dependencies and prepare the workspace carefully before running."),
      )
      .toBeVisible();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(document.querySelector("[data-skill-inspect-modal]")).toBeNull();
    });
    expect(document.activeElement).toBe(composer);
    expect(composer.value).toBe("Keep my draft intact");
    expect(timeline.scrollTop).toBe(240);

    const composerChip = await vi.waitFor(() => {
      const chip = screen.container.querySelector<HTMLButtonElement>(
        '[data-testid="rich-composer-host"] [data-skill-chip]',
      );
      expect(chip).not.toBeNull();
      return chip!;
    });
    await userEvent.click(composerChip);

    await expect
      .element(
        page.getByText("Install dependencies and prepare the workspace carefully before running."),
      )
      .toBeVisible();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(document.querySelector("[data-skill-inspect-modal]")).toBeNull();
    });
    expect(document.activeElement).toBe(composer);
    expect(composer.value).toBe("Keep my draft intact");
    expect(timeline.scrollTop).toBe(240);
  });

  it("handles modal quote into active composer, worktree queue isolation, explicit chip paths, transcript scan failure, and unmaximizing on quote", async () => {
    const ctx = await setup();
    const container = document.createElement("div");
    container.style.width = "1280px";
    container.style.height = "720px";
    document.body.appendChild(container);
    try {
      const claudeGammaMd =
        "---\nname: gamma-repo\ndescription: Claude gamma.\n---\n\nBuild with Claude.\n";
      const worktreeGammaMd =
        "---\nname: gamma-repo\ndescription: Worktree gamma.\n---\n\nWORKTREE_CONTENT_SENTINEL.\n";
      const extendedIo: SkillWorkspaceIo = {
        listEntries: ctx.io.listEntries,
        readFile: async (input) => {
          if (
            input.cwd === "/home/martin/repos/app" &&
            input.relativePath === ".claude/skills/gamma-repo/SKILL.md"
          ) {
            return {
              relativePath: input.relativePath,
              contents: claudeGammaMd,
              byteLength: claudeGammaMd.length,
              truncated: false,
              exists: true,
            };
          }
          if (
            input.cwd === "/home/martin/repos/app-wt" &&
            input.relativePath === ".agents/skills/gamma-repo/SKILL.md"
          ) {
            return {
              relativePath: input.relativePath,
              contents: worktreeGammaMd,
              byteLength: worktreeGammaMd.length,
              truncated: false,
              exists: true,
            };
          }
          return ctx.io.readFile(input);
        },
      };

      const mainGamma = ctx.catalog.items.find((item) => item.name === "gamma-repo")!;
      const wtGamma = {
        ...mainGamma,
        workspace: { ...mainGamma.workspace!, cwd: "/home/martin/repos/app-wt" },
      };
      expect(resolveSkillQueueKey(ENV_ID, wtGamma, ctx.catalog.projects)).not.toBe(
        resolveSkillQueueKey(ENV_ID, mainGamma, ctx.catalog.projects),
      );

      useComposerDraftStore.getState().setPrompt(THREAD_REF, "Keep draft");
      useRightPanelStore.getState().open(THREAD_REF, "skills");
      useRightPanelStore.getState().setMaximized(THREAD_REF, true);
      const onFocusComposer = vi.fn();
      const onOpenNewThread = vi.fn().mockResolvedValue({});
      const failingTranscript = vi
        .fn()
        .mockResolvedValue({ _tag: "Failure" as const, cause: "Transcript too large" });

      await using screen = await render(
        <RegistryContext.Provider value={ctx.registry}>
          <PortalContainerContext.Provider value={container}>
            <ToastProvider>
              <ThreadSkillsPanel
                environmentId={ENV_ID}
                threadRef={THREAD_REF}
                isServerThread
                composerDraftTarget={THREAD_REF}
                projectId={REPO_PROJECT_ID}
                threadCwd="/home/martin/repos/app-wt"
                providerId={CLAUDE_ID}
                driverKind={ProviderDriverKind.make("claudeAgent")}
                toolOverrides={undefined}
                turnItems={[]}
                canOperate
                canReadFiles
                catalog={ctx.catalog}
                io={extendedIo}
                loadThreadTranscript={failingTranscript}
                onFocusComposer={onFocusComposer}
              />
              <SkillInspectModalHost
                threadKey={scopedThreadKey(THREAD_REF)}
                composerDraftTarget={THREAD_REF}
                environmentId={ENV_ID}
                projectId={REPO_PROJECT_ID}
                threadCwd="/home/martin/repos/app-wt"
                providerId={CLAUDE_ID}
                catalog={ctx.catalog}
                io={extendedIo}
                canReadFiles
                onFocusComposer={onFocusComposer}
                onOpenNewThread={onOpenNewThread}
              />
            </ToastProvider>
          </PortalContainerContext.Provider>
        </RegistryContext.Provider>,
        { container },
      );

      await expect
        .element(screen.getByText("Could not scan earlier thread history."))
        .toBeVisible();
      await userEvent.click(screen.getByRole("button", { name: /alpha-core/ }).first());
      await userEvent.click(screen.getByRole("button", { name: "Drop skill into composer" }));
      await vi.waitFor(() => {
        expect(
          useRightPanelStore.getState().byThreadKey[scopedThreadKey(THREAD_REF)]?.maximized,
        ).toBeUndefined();
        expect(onFocusComposer).toHaveBeenCalled();
      });

      openSkillInspectModal({
        threadRef: THREAD_REF,
        skillName: "gamma-repo",
        skillPath: "/home/martin/repos/app/.claude/skills/gamma-repo/SKILL.md",
      });
      await expect.element(page.getByText("Build with Claude.")).toBeVisible();
      await userEvent.keyboard("{Escape}");

      openSkillInspectModal({
        threadRef: THREAD_REF,
        skillName: "gamma-repo",
        skillPath: "/home/martin/repos/app-wt/.agents/skills/gamma-repo/SKILL.md",
      });
      await expect.element(page.getByText("WORKTREE_CONTENT_SENTINEL.")).toBeVisible();
      expect(onOpenNewThread).not.toHaveBeenCalled();
      await userEvent.keyboard("{Escape}");
    } finally {
      ctx.registry.dispose();
      container.remove();
    }
  });
});
