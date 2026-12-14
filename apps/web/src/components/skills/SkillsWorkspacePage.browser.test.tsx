import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import {
  buildSkillsCatalog,
  discoverWorkspaceSkills,
} from "@t3tools/client-runtime/skills/catalog";
import { skillParamsKey } from "@t3tools/client-runtime/skills/params";
import {
  clearSkillReviewQueue,
  skillReviewQueueAtom,
} from "@t3tools/client-runtime/skills/tweak-store";
import type {
  SkillCatalogProject,
  SkillCatalogProvider,
  SkillWorkspaceIo,
} from "@t3tools/client-runtime/skills/types";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  type ProjectListEntriesResult,
  type ReviewDiffFileContentsResult,
  type ReviewDiffPreviewResult,
  type ServerConfig,
  type ServerProvider,
  type VcsStatusResult,
} from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { PortalContainerContext } from "~/components/ui/portal-container";
import { ToastProvider } from "~/components/ui/toast";
import type { RemoteOpenState } from "~/remoteOpen";
import { reviewEnvironment } from "~/state/review";
import { serverEnvironment } from "~/state/server";
import { vcsEnvironment } from "~/state/vcs";
import { act, render } from "../../../test/render";
import {
  SkillsWorkspaceView,
  type SkillsCatalogViewData,
  type SkillsWorkspaceSearch,
} from "./SkillsWorkspacePage";
import { resolveSkillActiveAbsolutePath } from "./skillNvimOpen";
import { useWebSkillsCatalog } from "./useWebSkillsCatalog";

const ENV_ID = EnvironmentId.make("env-1");
const AGENTS_PROJECT_ID = ProjectId.make("project-agents");
const REPO_PROJECT_ID = ProjectId.make("project-repo");
const SCRATCH_PROJECT_ID = ProjectId.make("project-scratch");
const CLAUDE_ID = ProviderInstanceId.make("claudeAgent");
const CODEX_ID = ProviderInstanceId.make("codex");

const ALPHA_MD = [
  "---",
  "name: alpha-core",
  "description: Core skill for verifying alpha workflows.",
  "---",
  "",
  "# Alpha Core",
  "",
  "Intro passage with a [supporting guide](references/guide.md) and a [sibling skill](../../../t3-pstack/plugins/pstack/skills/beta-pstack/SKILL.md).",
  "",
  "## Setup",
  "",
  "Install dependencies and prepare the workspace carefully before running.",
  "",
  ...Array.from({ length: 60 }, (_, idx) => `Filler line ${idx + 1} for scroll testing.\n`),
  "## Verification",
  "",
  "Run the focused verification command and inspect every assertion output.",
].join("\n");

const ALPHA_GUIDE_MD = [
  "# Alpha Reference Guide",
  "",
  "Detailed supporting instructions live inside references/guide.md.",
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

const REPO_MD = [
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
  "/home/martin/agents::skills/core/alpha-core/references/guide.md": ALPHA_GUIDE_MD,
  "/home/martin/agents::t3-pstack/plugins/pstack/skills/beta-pstack/SKILL.md": BETA_MD,
  "/home/martin/repos/app::.agents/skills/gamma-repo/SKILL.md": REPO_MD,
};

const DIRS: Readonly<Record<string, ProjectListEntriesResult["entries"]>> = {
  "/home/martin/agents::skills/core": [{ path: "skills/core/alpha-core", kind: "directory" }],
  "/home/martin/agents::skills/core/alpha-core": [
    { path: "skills/core/alpha-core/SKILL.md", kind: "file" },
    { path: "skills/core/alpha-core/references", kind: "directory" },
  ],
  "/home/martin/agents::skills/core/alpha-core/references": [
    { path: "skills/core/alpha-core/references/guide.md", kind: "file" },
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

function makeProviders(): readonly (SkillCatalogProvider &
  Pick<ServerProvider, "instanceId" | "displayName">)[] {
  return [
    {
      instanceId: CLAUDE_ID,
      displayName: "Claude",
      enabled: true,
      skills: [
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
      ],
    },
    {
      instanceId: CODEX_ID,
      displayName: "Codex",
      enabled: true,
      skills: [
        {
          name: "gamma-repo",
          path: "/home/martin/repos/app/.agents/skills/gamma-repo/SKILL.md",
          description: "Repo-local helper for app builds.",
          enabled: true,
          userInvocationOnly: false,
        },
      ],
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
    availableEditors: [],
    providers: makeProviders(),
  } as unknown as ServerConfig;
}

function makeWorkspaceIo(): SkillWorkspaceIo {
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
            exists: false,
          };
        }
        throw new Error(`ENOENT: ${input.relativePath}`);
      }
      return {
        relativePath: input.relativePath,
        contents,
        byteLength: contents.length,
        truncated: false,
        exists: true,
      };
    },
  };
}

async function setup(remoteOpenState: RemoteOpenState = { mode: "local-exec" }) {
  const io = makeWorkspaceIo();
  const projects = makeProjects();
  const providers = makeProviders();
  const discovered = await discoverWorkspaceSkills(projects, io);
  const built = buildSkillsCatalog({ projects, providers, discovered });
  const catalog: SkillsCatalogViewData = {
    ...built,
    projects,
    providers,
    isLoading: false,
    isRefreshing: false,
    error: null,
    refresh: vi.fn(),
  };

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
            additions: 2,
            deletions: 1,
            changeType: "change",
          },
          {
            path: "unrelated/other.md",
            additions: 9,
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

  const onNavigateSearch = vi.fn<(next: SkillsWorkspaceSearch) => void>();
  const onBack = vi.fn();
  const onOpenNewThread = vi.fn().mockResolvedValue({ draftId: "draft-1", threadId: "thread-1" });
  const onOpenScratchProject = vi.fn().mockResolvedValue({ id: SCRATCH_PROJECT_ID });
  const onOpenInNvim = vi.fn<(url: string) => Promise<boolean>>().mockResolvedValue(true);
  const loadDiffFileContents = vi.fn().mockResolvedValue({
    _tag: "Success" as const,
    value: {
      oldContents: "# Alpha Core\n\nOld rule.\n",
      newContents: "# Alpha Core\n\nUpdated rule.\nExtra line.\n",
    } satisfies ReviewDiffFileContentsResult,
  });

  const container = document.createElement("div");
  container.style.width = "1280px";
  container.style.height = "720px";

  return {
    io,
    catalog,
    registry,
    container,
    onNavigateSearch,
    onBack,
    onOpenNewThread,
    onOpenScratchProject,
    onOpenInNvim,
    remoteOpenState,
    loadDiffFileContents,
    [Symbol.dispose]: () => registry.dispose(),
  };
}

function renderWorkspace(ctx: Awaited<ReturnType<typeof setup>>) {
  return render(
    <RegistryContext.Provider value={ctx.registry}>
      <PortalContainerContext.Provider value={ctx.container}>
        <ToastProvider>
          <SkillsWorkspaceView
            activeEnvironmentId={ENV_ID}
            connectedEnvironments={[{ environmentId: ENV_ID, label: "Local" }]}
            onSelectEnvironment={() => {}}
            catalog={ctx.catalog}
            search={{}}
            onNavigateSearch={ctx.onNavigateSearch}
            onBack={ctx.onBack}
            onOpenNewThread={ctx.onOpenNewThread}
            onOpenScratchProject={ctx.onOpenScratchProject}
            onOpenInNvim={ctx.onOpenInNvim}
            remoteOpenState={ctx.remoteOpenState}
            io={ctx.io}
            canReadFiles
            loadDiffFileContents={ctx.loadDiffFileContents}
          />
        </ToastProvider>
      </PortalContainerContext.Provider>
    </RegistryContext.Provider>,
    { container: ctx.container, router: "/skills" },
  );
}

async function selectSubstring(container: HTMLElement, text: string) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let targetNode: Text | null = null;
  let startOffset = -1;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const idx = node.textContent?.indexOf(text) ?? -1;
    if (idx >= 0) {
      targetNode = node as Text;
      startOffset = idx;
      break;
    }
  }
  if (!targetNode || startOffset < 0) {
    throw new Error(`Could not find text node containing "${text}"`);
  }
  const targetEl = targetNode.parentElement!;
  const range = document.createRange();
  range.setStart(targetNode, startOffset);
  range.setEnd(targetNode, startOffset + text.length);
  const selection = window.getSelection()!;
  await act(() => {
    targetEl.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, isPrimary: true }),
    );
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    window.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, button: 0, isPrimary: true }),
    );
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0, detail: 1 }));
  });
}

describe("SkillsWorkspacePage", () => {
  it("filters catalog by search, origin, invocation, and provider while showing byte budget", async () => {
    using ctx = await setup();
    await using screen = await renderWorkspace(ctx);

    await expect.element(screen.getByRole("option", { name: /alpha-core/ })).toBeVisible();
    await expect.element(screen.getByRole("option", { name: /beta-pstack/ })).toBeVisible();
    await expect.element(screen.getByRole("option", { name: /gamma-repo/ })).toBeVisible();

    const summary = ctx.container.querySelector("[data-skill-byte-summary]");
    expect(summary?.textContent).toContain("Auto: 2");

    await userEvent.click(ctx.container.querySelector('[data-skill-origin-filter="t3-pstack"]')!);
    await expect.element(screen.getByRole("option", { name: /beta-pstack/ })).toBeVisible();
    expect(ctx.container.querySelectorAll('[role="option"]').length).toBe(1);

    await userEvent.click(ctx.container.querySelector('[data-skill-origin-filter="all"]')!);
    await userEvent.click(ctx.container.querySelector('[data-skill-invoke-filter="typed"]')!);
    expect(ctx.container.querySelectorAll('[role="option"]').length).toBe(1);
    await expect.element(screen.getByRole("option", { name: /beta-pstack/ })).toBeVisible();

    await userEvent.click(ctx.container.querySelector('[data-skill-invoke-filter="all"]')!);
    await userEvent.click(ctx.container.querySelector("[data-skill-provider-filter]")!);
    await userEvent.click(page.getByRole("menuitemradio", { name: "Codex" }));
    expect(ctx.container.querySelectorAll('[role="option"]').length).toBe(1);
    await expect.element(screen.getByRole("option", { name: /gamma-repo/ })).toBeVisible();
    expect(summary?.textContent).toContain("Auto: 1");

    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Search skills" }), "gamma");
    expect(ctx.container.querySelectorAll('[role="option"]').length).toBe(1);
    await expect.element(screen.getByRole("option", { name: /gamma-repo/ })).toBeVisible();
  });

  it("switches supporting files, toggles heading outline, and follows relative links", async () => {
    using ctx = await setup();
    await using screen = await renderWorkspace(ctx);

    await expect
      .element(screen.getByText(/Install dependencies and prepare the workspace/))
      .toBeVisible();

    const outlineAside = ctx.container.querySelector("[data-skill-outline]")!;
    expect(outlineAside.textContent).toContain("Setup");
    expect(outlineAside.textContent).toContain("Verification");

    const verificationHeading = Array.from(ctx.container.querySelectorAll("h2")).find((el) =>
      el.textContent?.includes("Verification"),
    )!;
    using scrollSpy = vi.spyOn(verificationHeading, "scrollIntoView").mockImplementation(() => {});
    await userEvent.click(ctx.container.querySelector('[data-skill-outline-item="section-1"]')!);
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });

    await userEvent.click(screen.getByRole("button", { name: "Collapse outline" }));
    expect(ctx.container.querySelector('[data-skill-outline-item="section-1"]')).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Expand outline" }));
    expect(ctx.container.querySelector('[data-skill-outline-item="section-1"]')).not.toBeNull();

    await userEvent.click(screen.getByRole("tab", { name: "references/guide.md" }));
    await expect
      .element(
        screen.getByText("Detailed supporting instructions live inside references/guide.md."),
      )
      .toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: "SKILL.md" }));
    await expect.element(screen.getByRole("link", { name: "supporting guide" })).toBeVisible();
    await userEvent.click(screen.getByRole("link", { name: "supporting guide" }));
    await expect
      .element(
        screen.getByText("Detailed supporting instructions live inside references/guide.md."),
      )
      .toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: "SKILL.md" }));
    await userEvent.click(screen.getByRole("link", { name: "sibling skill" }));
    await expect.element(screen.getByText("Follow every upstream pstack rule.")).toBeVisible();
  });

  it("opens Diff peek filtered to the skill folder and launches Test and New skill threads", async () => {
    using ctx = await setup();
    await using screen = await renderWorkspace(ctx);

    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Diff" }));
    await expect.element(page.getByText("Skill diff · alpha-core")).toBeVisible();
    await expect.element(page.getByText("skills/core/alpha-core/SKILL.md")).toBeVisible();
    expect(ctx.container.textContent).not.toContain("unrelated/other.md");
    await expect.element(page.getByText(/\+Updated rule\./)).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(ctx.container.querySelector('[data-slot="dialog-popup"][data-open]')).toBeNull();
    });

    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    await vi.waitFor(() => {
      expect(ctx.onOpenNewThread).toHaveBeenCalledWith(
        { environmentId: ENV_ID, projectId: SCRATCH_PROJECT_ID },
        { prompt: "/alpha-core " },
      );
    });

    ctx.onOpenNewThread.mockClear();
    const detailNewSkill = Array.from(ctx.container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "New skill",
    )!;
    await userEvent.click(detailNewSkill);
    await vi.waitFor(() => {
      expect(ctx.onOpenNewThread).toHaveBeenCalledWith(
        { environmentId: ENV_ID, projectId: AGENTS_PROJECT_ID },
        expect.objectContaining({
          prompt: expect.stringContaining("Use writing-for-agents to author a new skill"),
        }),
      );
    });
  });

  it("queues selection annotations into skillTweakStore and quotes into thread", async () => {
    using ctx = await setup();
    await using screen = await renderWorkspace(ctx);

    await expect
      .element(
        screen.getByText(
          "Install dependencies and prepare the workspace carefully before running.",
        ),
      )
      .toBeVisible();

    const readEl = ctx.container.querySelector<HTMLElement>("[data-skill-read-scroll]")!;
    await selectSubstring(readEl, "prepare the workspace carefully");

    await expect.element(page.getByRole("toolbar", { name: "Selection actions" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Queue note" }));
    await expect.element(page.getByRole("dialog", { name: "Queue annotation" })).toBeVisible();
    await userEvent.type(
      page.getByRole("textbox", { name: "Add an optional note" }),
      "Clarify setup step",
    );
    await userEvent.click(page.getByRole("button", { name: "Queue note" }));

    const queueKey = skillParamsKey({ environmentId: ENV_ID, skillId: "core:alpha-core" });
    await vi.waitFor(() => {
      const queue = ctx.registry.get(skillReviewQueueAtom(queueKey));
      expect(queue.notes).toHaveLength(1);
      expect(queue.notes[0]?.quote).toBe("prepare the workspace carefully");
      expect(queue.notes[0]?.note).toBe("Clarify setup step");
    });

    await expect.element(screen.getByText("1 queued change")).toBeVisible();
    expect(ctx.container.querySelector("[data-skill-queue-badge]")?.textContent).toBe("1");

    await selectSubstring(readEl, "Install dependencies");
    await expect.element(page.getByRole("toolbar", { name: "Selection actions" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Quote into thread" }));
    await vi.waitFor(() => {
      expect(ctx.onOpenNewThread).toHaveBeenCalledWith(
        { environmentId: ENV_ID, projectId: AGENTS_PROJECT_ID },
        expect.objectContaining({
          prompt: expect.stringContaining("> Install dependencies"),
        }),
      );
    });
  });

  it("supports vim navigation shortcuts and strictly guards focused inputs", async () => {
    using ctx = await setup();
    await using screen = await renderWorkspace(ctx);

    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();

    await userEvent.keyboard("j");
    await expect.element(screen.getByRole("heading", { name: "beta-pstack" })).toBeVisible();
    await userEvent.keyboard("k");
    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();

    const searchInput = ctx.container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await userEvent.keyboard("/");
    expect(document.activeElement).toBe(searchInput);
    await userEvent.type(searchInput, "jker");
    expect(searchInput.value).toBe("jker");

    await userEvent.keyboard("{Escape}");
    expect(searchInput.value).toBe("");
    expect(document.activeElement).not.toBe(searchInput);
    expect(ctx.onBack).not.toHaveBeenCalled();

    const readEl = ctx.container.querySelector<HTMLElement>("[data-skill-read-scroll]")!;
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(readEl);

    await userEvent.keyboard("j");
    await vi.waitFor(() => {
      expect(readEl.scrollTop).toBeGreaterThan(0);
    });
    const afterJ = readEl.scrollTop;

    await userEvent.keyboard("k");
    await vi.waitFor(() => {
      expect(readEl.scrollTop).toBeLessThan(afterJ);
    });

    await userEvent.keyboard("{Control>}d{/Control}");
    await vi.waitFor(() => {
      expect(readEl.scrollTop).toBeGreaterThan(0);
    });
    const afterHalfDown = readEl.scrollTop;

    await userEvent.keyboard("{Control>}u{/Control}");
    await vi.waitFor(() => {
      expect(readEl.scrollTop).toBeLessThan(afterHalfDown);
    });

    await userEvent.keyboard("G");
    await vi.waitFor(() => {
      expect(readEl.scrollTop).toBeGreaterThan(0);
    });

    await userEvent.keyboard("gg");
    await vi.waitFor(() => {
      expect(readEl.scrollTop).toBe(0);
    });

    await userEvent.keyboard("r");
    expect(
      ctx.container.querySelector('[data-skill-mode="read"]')?.getAttribute("aria-pressed"),
    ).toBe("true");

    await userEvent.keyboard("e");
    await vi.waitFor(() => {
      expect(
        ctx.container.querySelector('[data-skill-mode="edit"]')?.getAttribute("aria-pressed"),
      ).toBe("true");
      expect(ctx.container.querySelector("[data-skill-edit-pane]")).not.toBeNull();
    });

    await userEvent.keyboard("r");
    expect(
      ctx.container.querySelector('[data-skill-mode="read"]')?.getAttribute("aria-pressed"),
    ).toBe("true");

    await userEvent.keyboard("{Escape}");
    expect(ctx.onBack).toHaveBeenCalledTimes(1);
  });

  it("handles Ctrl+Enter queueing, focused-row Enter, search-Enter Test, Refresh body reload, and outline reset", async () => {
    using ctx = await setup();
    let alphaContents = ALPHA_MD;
    const dynamicIo: SkillWorkspaceIo = {
      listEntries: ctx.io.listEntries,
      readFile: async (input) => {
        if (input.relativePath === "skills/core/alpha-core/SKILL.md") {
          return {
            relativePath: input.relativePath,
            contents: alphaContents,
            byteLength: alphaContents.length,
            truncated: false,
            exists: true,
          };
        }
        return ctx.io.readFile(input);
      },
    };
    ctx.io = dynamicIo;

    await using screen = await renderWorkspace(ctx);

    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();
    await expect
      .element(screen.getByText(/Install dependencies and prepare the workspace/))
      .toBeVisible();

    const readEl = ctx.container.querySelector<HTMLElement>("[data-skill-read-scroll]")!;
    await selectSubstring(readEl, "prepare the workspace carefully");
    await userEvent.click(page.getByRole("button", { name: "Queue note" }));
    const noteBox = page.getByRole("textbox", { name: "Add an optional note" });
    await userEvent.type(noteBox, "Shortcut note");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    const queueKey = skillParamsKey({ environmentId: ENV_ID, skillId: "core:alpha-core" });
    await vi.waitFor(() => {
      const queue = ctx.registry.get(skillReviewQueueAtom(queueKey));
      expect(queue.notes).toHaveLength(1);
      expect(queue.notes[0]?.note).toBe("Shortcut note");
    });

    alphaContents = ALPHA_MD.replace(
      "Install dependencies and prepare the workspace carefully before running.",
      "Freshly reloaded alpha instructions after refresh.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Refresh skills" }));
    await expect
      .element(screen.getByText("Freshly reloaded alpha instructions after refresh."))
      .toBeVisible();

    await userEvent.click(ctx.container.querySelector('[data-skill-outline-item="section-1"]')!);
    expect(
      ctx.container.querySelector('[data-skill-outline-item="section-1"]')?.className,
    ).toContain("bg-accent");
    await userEvent.keyboard("j");
    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();

    const betaRow = ctx.container.querySelector<HTMLElement>(
      '[data-skill-row-id="t3-pstack:beta-pstack"]',
    )!;
    await act(() => {
      betaRow.focus();
    });
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("heading", { name: "beta-pstack" })).toBeVisible();
    expect(
      ctx.container.querySelector('[data-skill-outline-item="section-1"]')?.className ?? "",
    ).not.toContain("bg-accent");

    await userEvent.keyboard("/");
    await userEvent.keyboard("gamma{Enter}");
    await expect.element(screen.getByRole("heading", { name: "gamma-repo" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    await vi.waitFor(() => {
      expect(ctx.onOpenNewThread).toHaveBeenCalledWith(
        { environmentId: ENV_ID, projectId: SCRATCH_PROJECT_ID },
        { prompt: "/gamma-repo " },
      );
    });
  });

  it("keeps catalog vim paging separate from reader and stays readable on narrow screens and many file tabs", async () => {
    using ctx = await setup();
    const extraFiles = Array.from({ length: 19 }, (_, idx) => ({
      path: `skills/core/alpha-core/references/ref-${idx + 1}.md`,
      kind: "file" as const,
    }));
    const manyItems = Array.from({ length: 24 }, (_, idx) => ({
      ...ctx.catalog.items[0]!,
      id: `core:item-${idx}`,
      name: `item-${idx}`,
    }));
    ctx.catalog = { ...ctx.catalog, items: manyItems };
    ctx.io = {
      listEntries: async (input) => {
        if (input.directoryPath === "skills/core/alpha-core/references") {
          return { entries: extraFiles, truncated: false };
        }
        return ctx.io.listEntries(input);
      },
      readFile: ctx.io.readFile,
    };

    ctx.container.style.width = "900px";
    ctx.container.style.height = "600px";
    await using screen = await renderWorkspace(ctx);

    await expect.element(screen.getByRole("heading", { name: "item-0" })).toBeVisible();
    const readEl = ctx.container.querySelector<HTMLElement>("[data-skill-read-scroll]")!;
    expect(readEl.getBoundingClientRect().top).toBeLessThan(260);

    await userEvent.keyboard("G");
    await expect.element(screen.getByRole("heading", { name: "item-23" })).toBeVisible();
    expect(readEl.scrollTop).toBe(0);
    await userEvent.keyboard("gg");
    await expect.element(screen.getByRole("heading", { name: "item-0" })).toBeVisible();
    expect(readEl.scrollTop).toBe(0);

    ctx.container.style.width = "390px";
    await vi.waitFor(() => {
      const detail = ctx.container.querySelector<HTMLElement>("[data-skill-detail]")!;
      expect(detail.getBoundingClientRect().width).toBeGreaterThanOrEqual(380);
      const article = ctx.container.querySelector<HTMLElement>("[data-skill-citation-source]")!;
      expect(article.getBoundingClientRect().width).toBeGreaterThan(250);
      const expandOutline = ctx.container.querySelector<HTMLElement>(
        'button[aria-label="Expand outline"]',
      );
      expect(expandOutline).not.toBeNull();
      expect(expandOutline!.getBoundingClientRect().left).toBeLessThan(390);
    });
  });

  it("reports isLoading while connected environment config is still null", async () => {
    const emptyRegistry = AtomRegistry.make({
      initialValues: [Atom.initialValue(serverEnvironment.configValueAtom(ENV_ID), null)],
    });
    function Probe() {
      const catalog = useWebSkillsCatalog(ENV_ID);
      return <div data-loading={String(catalog.isLoading)} />;
    }
    try {
      await using screen = await render(
        <RegistryContext.Provider value={emptyRegistry}>
          <Probe />
        </RegistryContext.Provider>,
      );
      expect(screen.container.querySelector("[data-loading]")?.getAttribute("data-loading")).toBe(
        "true",
      );
    } finally {
      emptyRegistry.dispose();
    }
  });

  it("renders full-height Edit tab with live Auto/Typed frontmatter byte deltas", async () => {
    using ctx = await setup();
    await using screen = await renderWorkspace(ctx);

    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();
    await userEvent.click(ctx.container.querySelector('[data-skill-mode="edit"]')!);

    await vi.waitFor(() => {
      const shadowRoot = ctx.container.querySelector("diffs-container")?.shadowRoot;
      expect(shadowRoot?.querySelector('[data-content][contenteditable="true"]')).not.toBeNull();
    });

    const editorShell = ctx.container.querySelector<HTMLElement>("[data-skill-code-editor]")!;
    expect(editorShell.getBoundingClientRect().height).toBeGreaterThan(350);

    const deltaEl = ctx.container.querySelector<HTMLElement>("[data-skill-trigger-delta]")!;
    expect(deltaEl.textContent).toContain("Auto: 41 B · Total: 74 B");

    const descriptionInput = screen.getByRole("textbox", { name: "Trigger description" });
    await userEvent.type(descriptionInput, " Extra text.");
    await vi.waitFor(() => {
      expect(deltaEl.textContent).toContain("Auto: 41 B → 53 B (+12 B) · Total: 86 B");
    });
    expect(ctx.container.querySelector("[data-skill-queue-badge]")?.textContent).toBe("1");

    await userEvent.click(ctx.container.querySelector('[data-skill-trigger-invoke="typed"]')!);
    await vi.waitFor(() => {
      expect(deltaEl.textContent).toContain("Auto: 41 B → 0 B (−41 B, Typed) · Total: 33 B");
    });

    await userEvent.click(ctx.container.querySelector("[data-skill-edit-reset]")!);
    await vi.waitFor(() => {
      expect(deltaEl.textContent).toContain("Auto: 41 B · Total: 74 B");
      expect(ctx.container.querySelector("[data-skill-queue-badge]")).toBeNull();
    });

    await userEvent.click(screen.getByRole("tab", { name: "references/guide.md" }));
    await vi.waitFor(() => {
      expect(ctx.container.querySelector("[data-skill-file-header]")).not.toBeNull();
      expect(ctx.container.querySelector("[data-skill-frontmatter-bar]")).toBeNull();
    });
    expect(ctx.container.querySelector("[data-skill-file-header]")?.textContent).toContain(
      "guide.md",
    );
  });

  it("accumulates Read annotation, frontmatter edit, and full-text edit in one queue and hands off via Iterate in T3", async () => {
    using ctx = await setup();
    await using screen = await renderWorkspace(ctx);

    await expect
      .element(
        screen.getByText(
          "Install dependencies and prepare the workspace carefully before running.",
        ),
      )
      .toBeVisible();

    const readEl = ctx.container.querySelector<HTMLElement>("[data-skill-read-scroll]")!;
    await selectSubstring(readEl, "prepare the workspace carefully");
    await userEvent.click(page.getByRole("button", { name: "Queue note" }));
    await userEvent.type(
      page.getByRole("textbox", { name: "Add an optional note" }),
      "Clarify setup step",
    );
    await userEvent.click(page.getByRole("button", { name: "Queue note" }));

    await userEvent.click(ctx.container.querySelector('[data-skill-mode="edit"]')!);
    await vi.waitFor(() => {
      const shadowRoot = ctx.container.querySelector("diffs-container")?.shadowRoot;
      expect(shadowRoot?.querySelector('[data-content][contenteditable="true"]')).not.toBeNull();
    });

    await userEvent.click(ctx.container.querySelector('[data-skill-trigger-invoke="typed"]')!);

    const shadowRoot = ctx.container.querySelector("diffs-container")!.shadowRoot!;
    const bodyLine = shadowRoot.querySelector<HTMLElement>('[data-line="6"]');
    expect(bodyLine).not.toBeNull();
    await userEvent.click(bodyLine!);
    await userEvent.keyboard(" UPDATED");

    await vi.waitFor(() => {
      expect(ctx.container.querySelector("[data-skill-queue-badge]")?.textContent).toBe("3");
    });
    await expect.element(screen.getByText("3 queued changes")).toBeVisible();

    await userEvent.click(ctx.container.querySelector("[data-skill-queue-toggle]")!);
    expect(ctx.container.querySelector('[data-skill-queue-item="trigger-edit"]')).not.toBeNull();
    expect(ctx.container.querySelector('[data-skill-queue-item="fulltext-edit"]')).not.toBeNull();
    expect(ctx.container.querySelector('[data-skill-queue-item="annotation"]')).not.toBeNull();

    await userEvent.click(ctx.container.querySelector("[data-skill-iterate-button]")!);

    await vi.waitFor(() => {
      expect(ctx.onOpenNewThread).toHaveBeenCalledTimes(1);
    });
    const [projectRef, options] = ctx.onOpenNewThread.mock.calls[0]!;
    expect(projectRef).toEqual({ environmentId: ENV_ID, projectId: AGENTS_PROJECT_ID });
    expect(options.prompt).toContain("Update the `alpha-core` skill");
    expect(options.prompt).toContain("## Trigger and invocation");
    expect(options.prompt).toContain("auto → typed");
    expect(options.prompt).toContain("## Full-text edits");
    expect(options.prompt).toContain("UPDATED");
    expect(options.prompt).toContain("## Passage annotations");
    expect(options.prompt).toContain("> prepare the workspace carefully");
    expect(options.prompt).toContain("Clarify setup step");

    const queueKey = skillParamsKey({ environmentId: ENV_ID, skillId: "core:alpha-core" });
    await vi.waitFor(() => {
      expect(ctx.container.querySelector("[data-skill-review-queue-footer]")).toBeNull();
      const queue = ctx.registry.get(skillReviewQueueAtom(queueKey));
      expect(queue.triggerDraft).toBeNull();
      expect(queue.notes).toHaveLength(0);
    });
  });

  it("opens active skill file in nvim for local and remote hosts while guarding editor and input keystrokes", async () => {
    using ctx = await setup();
    await using screen = await renderWorkspace(ctx);

    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();

    await userEvent.click(ctx.container.querySelector("[data-skill-open-nvim]")!);
    await vi.waitFor(() => {
      expect(ctx.onOpenInNvim).toHaveBeenCalledWith(
        "zed://ssh/localhost/home/martin/agents/skills/core/alpha-core/SKILL.md?mode=nvim",
      );
    });

    ctx.onOpenInNvim.mockClear();
    await userEvent.keyboard("o");
    await vi.waitFor(() => {
      expect(ctx.onOpenInNvim).toHaveBeenCalledWith(
        "zed://ssh/localhost/home/martin/agents/skills/core/alpha-core/SKILL.md?mode=nvim",
      );
    });

    ctx.onOpenInNvim.mockClear();
    await userEvent.click(screen.getByRole("tab", { name: "references/guide.md" }));
    await expect
      .element(
        screen.getByText("Detailed supporting instructions live inside references/guide.md."),
      )
      .toBeVisible();
    await userEvent.keyboard("o");
    await vi.waitFor(() => {
      expect(ctx.onOpenInNvim).toHaveBeenCalledWith(
        "zed://ssh/localhost/home/martin/agents/skills/core/alpha-core/references/guide.md?mode=nvim",
      );
    });

    await userEvent.click(screen.getByRole("tab", { name: "SKILL.md" }));
    await userEvent.click(ctx.container.querySelector('[data-skill-mode="edit"]')!);
    await vi.waitFor(() => {
      const shadowRoot = ctx.container.querySelector("diffs-container")?.shadowRoot;
      expect(shadowRoot?.querySelector('[data-content][contenteditable="true"]')).not.toBeNull();
    });

    ctx.onOpenInNvim.mockClear();
    const descriptionInput = screen.getByRole("textbox", { name: "Trigger description" });
    await userEvent.type(descriptionInput, " oje");
    expect(ctx.onOpenInNvim).not.toHaveBeenCalled();
    expect(
      ctx.container.querySelector('[data-skill-mode="edit"]')?.getAttribute("aria-pressed"),
    ).toBe("true");

    const shadowRoot = ctx.container.querySelector("diffs-container")!.shadowRoot!;
    const bodyLine = shadowRoot.querySelector<HTMLElement>('[data-line="6"]')!;
    await userEvent.click(bodyLine);
    await userEvent.keyboard("ojr{Escape}");
    expect(ctx.onOpenInNvim).not.toHaveBeenCalled();
    expect(ctx.onBack).not.toHaveBeenCalled();
    expect(
      ctx.container.querySelector('[data-skill-mode="edit"]')?.getAttribute("aria-pressed"),
    ).toBe("true");
    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();
  });

  it("opens active skill file in nvim for remote hosts and disables when remote open is unavailable", async () => {
    using remoteCtx = await setup({
      mode: "remote-links",
      host: { kind: "ssh-alias", host: "devbox", username: "martin" },
    });
    {
      await using remoteScreen = await renderWorkspace(remoteCtx);
      await expect.element(remoteScreen.getByRole("heading", { name: "alpha-core" })).toBeVisible();

      await userEvent.click(remoteCtx.container.querySelector("[data-skill-open-nvim]")!);
      await vi.waitFor(() => {
        expect(remoteCtx.onOpenInNvim).toHaveBeenCalledWith(
          "zed://ssh/martin@devbox/home/martin/agents/skills/core/alpha-core/SKILL.md?mode=nvim",
        );
      });

      remoteCtx.onOpenInNvim.mockClear();
      await userEvent.keyboard("o");
      await vi.waitFor(() => {
        expect(remoteCtx.onOpenInNvim).toHaveBeenCalledWith(
          "zed://ssh/martin@devbox/home/martin/agents/skills/core/alpha-core/SKILL.md?mode=nvim",
        );
      });
    }

    using unavailableCtx = await setup({ mode: "remote-unavailable" });
    await using unavailableScreen = await renderWorkspace(unavailableCtx);
    await expect
      .element(unavailableScreen.getByRole("heading", { name: "alpha-core" }))
      .toBeVisible();
    await expect
      .element(unavailableScreen.getByRole("button", { name: "Open in nvim" }))
      .toBeDisabled();

    await userEvent.keyboard("o");
    expect(unavailableCtx.onOpenInNvim).not.toHaveBeenCalled();
    await expect.element(page.getByText("Could not open in nvim")).toBeVisible();
  });

  it("preserves frontmatter+body sync, equal-length draft renders, in-flight submission edits, per-skill submitting state, Edit j guard, and directory SKILL.md paths", async () => {
    using ctx = await setup();
    const metaDirSkill = {
      ...ctx.catalog.items[0]!,
      workspace: null,
      rawPath: "/opt/Some skills/example #1",
    };
    expect(resolveSkillActiveAbsolutePath(metaDirSkill, null)).toBe(
      "/opt/Some skills/example #1/SKILL.md",
    );

    let resolveAlpha!: () => void;
    ctx.onOpenNewThread.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveAlpha = resolve;
        }),
    );

    await using screen = await renderWorkspace(ctx);
    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();
    await userEvent.click(ctx.container.querySelector('[data-skill-mode="edit"]')!);
    await vi.waitFor(() => {
      expect(
        ctx.container
          .querySelector("diffs-container")
          ?.shadowRoot?.querySelector('[data-content][contenteditable="true"]'),
      ).not.toBeNull();
    });

    const shadow = () => ctx.container.querySelector("diffs-container")!.shadowRoot!;
    await userEvent.click(shadow().querySelector<HTMLElement>('[data-line="2"]')!);
    await userEvent.keyboard("X");
    await userEvent.click(ctx.container.querySelector('[data-skill-trigger-invoke="typed"]')!);
    await userEvent.keyboard("j");
    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();

    await userEvent.click(shadow().querySelector<HTMLElement>('[data-line="6"]')!);
    await userEvent.keyboard("{End}{Backspace}X");
    const alphaKey = skillParamsKey({ environmentId: ENV_ID, skillId: "core:alpha-core" });
    await vi.waitFor(() => {
      const q = ctx.registry.get(skillReviewQueueAtom(alphaKey));
      expect(q.triggerDraft?.invoke).toBe("typed");
      expect(q.notes.some((n) => n.source === "fulltext-edit" && n.note.includes("CorX"))).toBe(
        true,
      );
    });

    await userEvent.click(screen.getByRole("tab", { name: "references/guide.md" }));
    await vi.waitFor(() => {
      expect(ctx.container.querySelector("[data-skill-file-header]")?.textContent).toContain(
        "guide.md",
      );
    });
    await userEvent.click(screen.getByRole("tab", { name: "SKILL.md" }));
    await vi.waitFor(() => {
      expect(shadow().querySelector('[data-line="6"]')?.textContent).toContain("CorX");
    });

    await userEvent.click(
      ctx.container.querySelector('[data-skill-row-id="t3-pstack:beta-pstack"]')!,
    );
    await expect.element(screen.getByRole("heading", { name: "beta-pstack" })).toBeVisible();
    await vi.waitFor(() => {
      expect(ctx.container.querySelector('[data-skill-trigger-invoke="auto"]')).not.toBeNull();
    });
    await userEvent.click(ctx.container.querySelector('[data-skill-trigger-invoke="auto"]')!);
    await userEvent.click(ctx.container.querySelector('[data-skill-row-id="core:alpha-core"]')!);
    await expect.element(screen.getByRole("heading", { name: "alpha-core" })).toBeVisible();
    await vi.waitFor(() => {
      expect(shadow().querySelector('[data-content][contenteditable="true"]')).not.toBeNull();
    });

    await userEvent.click(ctx.container.querySelector("[data-skill-iterate-button]")!);
    await userEvent.click(shadow().querySelector<HTMLElement>('[data-line="6"]')!);
    await userEvent.keyboard(" UNSENT");

    await userEvent.click(
      ctx.container.querySelector('[data-skill-row-id="t3-pstack:beta-pstack"]')!,
    );
    await expect.element(screen.getByRole("heading", { name: "beta-pstack" })).toBeVisible();
    const betaIterate = ctx.container.querySelector<HTMLButtonElement>(
      "[data-skill-iterate-button]",
    )!;
    expect(betaIterate.disabled).toBe(false);
    expect(betaIterate.textContent).toContain("Iterate in T3");

    resolveAlpha();
    await vi.waitFor(() => {
      const q = ctx.registry.get(skillReviewQueueAtom(alphaKey));
      expect(q.triggerDraft).toBeNull();
      expect(q.notes).toHaveLength(1);
      expect(q.notes[0]?.note).toContain("UNSENT");
    });
  });
});
