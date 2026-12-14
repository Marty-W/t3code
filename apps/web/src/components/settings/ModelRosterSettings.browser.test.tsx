import "~/index.css";
import {
  buildLandModelRosterPrompt,
  MODEL_RULES_RELATIVE_PATH,
  MODEL_SHEET_RELATIVE_PATH,
  type ModelRules,
} from "@t3tools/client-runtime/model-roster";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  type ProjectReadFileResult,
  type ServerProvider,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { MODEL_ROSTER_PRESETS_STORAGE_KEY } from "./modelRosterPresets";
import {
  ModelRosterEditorView,
  ModelRosterEmptyView,
  type AgentsProjectTarget,
} from "./ModelRosterSettings";

const envId = EnvironmentId.make("env-local");
const agentsProjectId = ProjectId.make("proj-agents");

const agentsTarget: AgentsProjectTarget = {
  environmentId: envId,
  environmentLabel: "Local",
  project: {
    id: agentsProjectId,
    title: "agents",
    workspaceRoot: "/home/martin/agents",
  },
};

const sampleRules: ModelRules = {
  tiers: {
    default: "codex/gpt-6.3-astra reasoningEffort=high",
    panel: ["codex/gpt-6.3-astra reasoningEffort=xhigh", "claudeAgent/claude-opus-5-5 effort=high"],
  },
  roles: [
    { role: "feature, refactoring", tier: "default", skill: "poteto-mode" },
    { role: "bug-fix", tier: "default", skill: "poteto-mode" },
    { role: "arena runners", tier: "panel", skill: "arena" },
  ],
};

const sampleSheet = [
  "# pstack model configuration (T3).",
  "# budget: medium (high)",
  "feature, refactoring: codex/gpt-6.3-astra reasoningEffort=high",
  "arena runners: codex/gpt-6.3-astra reasoningEffort=xhigh, claudeAgent/claude-opus-5-5 effort=high",
  "session hook: off",
  "",
].join("\n");

const sampleProviders: readonly ServerProvider[] = [
  {
    instanceId: ProviderInstanceId.make("codex"),
    driver: "codex",
    displayName: "Codex",
    enabled: true,
    status: "ready",
    models: [
      {
        slug: "gpt-6.3-astra",
        name: "GPT-6.3 Astra",
        supportsTextGeneration: true,
        capabilities: {
          optionDescriptors: [
            {
              id: "reasoningEffort",
              label: "Reasoning",
              type: "select",
              options: [
                { id: "medium", label: "Medium" },
                { id: "high", label: "High" },
                { id: "xhigh", label: "XHigh" },
              ],
            },
          ],
        },
      },
    ],
  } as unknown as ServerProvider,
  {
    instanceId: ProviderInstanceId.make("claudeAgent"),
    driver: "claudeAgent",
    displayName: "Claude",
    enabled: true,
    status: "ready",
    models: [
      {
        slug: "claude-opus-5-5",
        name: "Claude Opus 5.5",
        supportsTextGeneration: true,
        capabilities: {
          optionDescriptors: [
            {
              id: "effort",
              label: "Effort",
              type: "select",
              options: [
                { id: "medium", label: "Medium" },
                { id: "high", label: "High" },
                { id: "xhigh", label: "XHigh" },
              ],
            },
          ],
        },
      },
    ],
  } as unknown as ServerProvider,
  {
    instanceId: ProviderInstanceId.make("antigravity"),
    driver: "antigravity",
    displayName: "Antigravity",
    enabled: true,
    status: "ready",
    models: [
      {
        slug: "gemini-4-neon",
        name: "Gemini 4 Neon",
        supportsTextGeneration: true,
        capabilities: {
          optionDescriptors: [
            {
              id: "thought_level",
              label: "Thinking",
              type: "select",
              options: [
                { id: "high", label: "High" },
                { id: "xhigh", label: "XHigh" },
              ],
            },
          ],
        },
      },
    ],
  } as unknown as ServerProvider,
];

function makeFileResult(relativePath: string, contents: string): ProjectReadFileResult {
  return {
    relativePath,
    contents,
    byteLength: contents.length,
    truncated: false,
    exists: true,
  };
}

function setup() {
  window.localStorage.removeItem(MODEL_ROSTER_PRESETS_STORAGE_KEY);
}

function editorElement(options?: {
  canWritePermission?: boolean;
  onWriteSheet?: (markdown: string) => Promise<string | null>;
}) {
  return (
    <ModelRosterEditorView
      target={agentsTarget}
      targets={[agentsTarget]}
      providers={sampleProviders}
      sheetFile={makeFileResult(MODEL_SHEET_RELATIVE_PATH, sampleSheet)}
      sheetError={null}
      rulesFile={makeFileResult(MODEL_RULES_RELATIVE_PATH, JSON.stringify(sampleRules))}
      rulesError={null}
      canWritePermission={options?.canWritePermission ?? true}
      gitHasUncommittedSheet={false}
      onSelectEnvironment={vi.fn()}
      onWriteSheet={options?.onWriteSheet ?? vi.fn(async () => null)}
      onReload={vi.fn()}
    />
  );
}

describe("ModelRosterSettings", () => {
  it("shows empty states when no environment is connected or ~/agents is missing", async () => {
    setup();
    {
      await using _screen = await render(<ModelRosterEmptyView reason="no-environment" />);
      await expect.element(page.getByText("No environment connected")).toBeVisible();
    }

    await using _screen = await render(<ModelRosterEmptyView reason="no-agents-project" />);
    await expect.element(page.getByText("Agents project not found")).toBeVisible();
  });

  it("edits roles inline, surfaces live panel validation errors, and saves via diff preview", async () => {
    setup();
    const onWriteSheet = vi.fn(async (_markdown: string) => null);
    await using _screen = await render(editorElement({ onWriteSheet }));

    await expect.element(page.getByText("feature, refactoring")).toBeVisible();
    await expect.element(page.getByText("arena runners")).toBeVisible();

    await userEvent.click(page.getByRole("combobox", { name: "feature, refactoring provider" }));
    await userEvent.click(page.getByRole("option", { name: "Claude" }));

    await expect.element(page.getByText("1 role changed")).toBeVisible();

    const removeButtons = page.getByRole("button", { name: "Remove seat" }).all();
    await userEvent.click(removeButtons[1]!);

    await expect
      .element(page.getByText(/Panel needs at least two model families, got gpt/))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

    await userEvent.click(page.getByRole("button", { name: "Add seat" }));
    const arenaProviders = page.getByRole("combobox", { name: "arena runners provider" }).all();
    await userEvent.click(arenaProviders[1]!);
    await userEvent.click(page.getByRole("option", { name: "Antigravity" }));

    await expect
      .element(page.getByText(/Panel needs at least two model families/))
      .not.toBeInTheDocument();

    await userEvent.click(page.getByRole("button", { name: "Preview diff" }));
    await expect.element(page.getByText("Pending model roster changes")).toBeVisible();
    await expect
      .element(page.getByText(/\+ feature, refactoring: claudeAgent\/claude-opus-5-5 effort=high/))
      .toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Save to disk" }));
    await vi.waitFor(() => expect(onWriteSheet).toHaveBeenCalledOnce());

    const writtenMarkdown = onWriteSheet.mock.calls[0]![0]!;
    expect(writtenMarkdown).toContain("# pstack model configuration (T3).");
    expect(writtenMarkdown).toContain(
      "feature, refactoring: claudeAgent/claude-opus-5-5 effort=high",
    );
    expect(writtenMarkdown).toContain("session hook: off");
  });

  it("previews and applies bulk swap across matching roles", async () => {
    setup();
    await using _screen = await render(editorElement());

    await userEvent.click(page.getByRole("button", { name: "Bulk swap" }));
    await expect.element(page.getByText("Bulk model swap")).toBeVisible();

    await userEvent.click(page.getByRole("combobox", { name: "Replacement model" }));
    await userEvent.click(page.getByRole("option", { name: "antigravity/gemini-4-neon" }));

    await expect.element(page.getByText("3 changes")).toBeVisible();
    await expect
      .element(page.getByText("+ antigravity/gemini-4-neon thought_level=xhigh"))
      .toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Apply swap" }));
    await expect.element(page.getByText("3 roles changed")).toBeVisible();
  });

  it("saves, applies, and deletes presets in localStorage", async () => {
    setup();
    await using _screen = await render(editorElement());

    await userEvent.click(page.getByRole("combobox", { name: "bug-fix provider" }));
    await userEvent.click(page.getByRole("option", { name: "inherit-parent" }));
    await expect.element(page.getByText("1 role changed")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Presets" }));
    await userEvent.fill(page.getByRole("textbox", { name: "Preset name" }), "Daily Neon");
    await userEvent.click(page.getByRole("button", { name: "Save preset" }));
    await expect.element(page.getByText("Daily Neon")).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await userEvent.click(page.getByRole("button", { name: "Reset" }));
    await expect.element(page.getByText("1 role changed")).not.toBeInTheDocument();

    await userEvent.click(page.getByRole("button", { name: /Presets \(1\)/ }));
    await userEvent.click(page.getByRole("button", { name: "Apply" }));
    await expect.element(page.getByText("1 role changed")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: /Presets \(1\)/ }));
    await userEvent.click(page.getByRole("button", { name: "Delete preset Daily Neon" }));
    await expect.element(page.getByText("No saved presets yet.")).toBeVisible();
  });

  it("respects write permissions and launches a pre-filled Commit & push draft thread", async () => {
    setup();
    await using _screen = await render(editorElement({ canWritePermission: false }));

    await expect.element(page.getByText("Write permission required")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Bulk swap" })).toBeDisabled();

    await userEvent.click(page.getByRole("button", { name: "Commit & push" }));
    const drafts = useComposerDraftStore.getState();
    const draftIds = Object.keys(drafts.draftThreadsByThreadKey) as DraftId[];
    expect(draftIds.length).toBeGreaterThan(0);
    const matchingDraftId = draftIds.find(
      (id) => drafts.getComposerDraft(id)?.prompt === buildLandModelRosterPrompt(),
    );
    expect(matchingDraftId).toBeDefined();
    expect(drafts.getDraftSession(matchingDraftId!)).toMatchObject({
      environmentId: envId,
      projectId: agentsProjectId,
    });
  });
});
