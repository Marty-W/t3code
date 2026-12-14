import { expect, it } from "vite-plus/test";
import {
  activeSheetModels,
  applyBulkSwap,
  applyPresetToRows,
  applyRosterEdits,
  applyTargetSelection,
  buildRosterDiff,
  buildRosterView,
  capturePresetRows,
  modelFamily,
  panelFamilies,
  parseEntryGrammar,
  previewBulkSwap,
  serialiseEntry,
  splitModelOptions,
  validatePresetName,
  validateRow,
  type ModelRules,
  type RosterOffer,
} from "./modelRoster";

const offer: RosterOffer = {
  providers: [
    {
      id: "codex",
      label: "Codex",
      models: [
        {
          id: "gpt-6.3-astra",
          label: "GPT-6.3 Astra",
          options: [
            {
              id: "reasoningEffort",
              label: "Reasoning",
              values: [
                { id: "medium", label: "Medium" },
                { id: "high", label: "High" },
                { id: "xhigh", label: "XHigh" },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "claudeAgent",
      label: "Claude",
      models: [
        {
          id: "claude-opus-5-5",
          label: "Claude Opus 5.5",
          options: [
            {
              id: "effort",
              label: "Effort",
              values: [
                { id: "medium", label: "Medium" },
                { id: "high", label: "High" },
                { id: "xhigh", label: "XHigh" },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "antigravity",
      label: "Antigravity",
      models: [
        {
          id: "gemini-4-neon",
          label: "Gemini 4 Neon",
          options: [
            {
              id: "thought_level",
              label: "Thinking",
              values: [
                { id: "high", label: "High" },
                { id: "xhigh", label: "XHigh" },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const rules: ModelRules = {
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

it("parses models.md, preserves comments on surgical edits, and inserts newly set roles", () => {
  const view = buildRosterView(sampleSheet, rules, offer);
  expect(view.budget).toBe("medium (high)");
  expect(view.sessionHook).toBe("off");
  expect(view.rows.map((row) => [row.role, row.panel, row.initialValue])).toEqual([
    ["feature, refactoring", false, "codex/gpt-6.3-astra reasoningEffort=high"],
    ["bug-fix", false, null],
    [
      "arena runners",
      true,
      "codex/gpt-6.3-astra reasoningEffort=xhigh, claudeAgent/claude-opus-5-5 effort=high",
    ],
  ]);

  const updatedRows = view.rows.map((row) =>
    row.role === "feature, refactoring"
      ? {
          ...row,
          entries: [applyTargetSelection(row.entries[0]!, "claudeAgent", "claude-opus-5-5", offer)],
        }
      : row.role === "bug-fix"
        ? {
            ...row,
            entries: [{ kind: "inherit" as const, alias: "inherit-parent" as const }],
          }
        : row,
  );
  const diffs = buildRosterDiff(updatedRows, offer);
  expect(diffs).toEqual([
    {
      role: "feature, refactoring",
      key: "feature, refactoring",
      before: "codex/gpt-6.3-astra reasoningEffort=high",
      after: "claudeAgent/claude-opus-5-5 effort=high",
    },
    {
      role: "bug-fix",
      key: "bug-fix",
      before: "codex/gpt-6.3-astra reasoningEffort=high",
      after: "inherit-parent",
    },
  ]);

  const edited = applyRosterEdits(sampleSheet, updatedRows, offer);
  expect(edited.markdown).toContain("# pstack model configuration (T3).");
  expect(edited.markdown).toContain("# budget: medium (high)");
  expect(edited.markdown).toContain(
    "feature, refactoring: claudeAgent/claude-opus-5-5 effort=high",
  );
  expect(edited.markdown).toContain("bug-fix: inherit-parent");
  expect(edited.markdown).toContain("session hook: off");
});

it("validates single roles, panel multi-family rules, and catalog options", () => {
  expect(modelFamily("claude-fable-5-2")).toBe("claude-fable");
  expect(modelFamily("claude-opus-5-5")).toBe("claude");
  expect(parseEntryGrammar("inherit-parent effort=high").ok).toBe(false);

  const singleFamilyPanel = [
    { kind: "target" as const, provider: "codex", model: "gpt-6.3-astra", options: [] },
    { kind: "inherit" as const, alias: "inherit-parent" as const },
  ];
  expect(panelFamilies(singleFamilyPanel, offer)).toEqual(["gpt"]);
  expect(validateRow({ panel: true }, singleFamilyPanel, offer)[0]).toContain(
    "at least two model families",
  );

  const validPanel = [
    {
      kind: "target" as const,
      provider: "codex",
      model: "gpt-6.3-astra",
      options: [["reasoningEffort", "xhigh"]] as const,
    },
    {
      kind: "target" as const,
      provider: "antigravity",
      model: "gemini-4-neon",
      options: [["thought_level", "high"]] as const,
    },
  ];
  expect(validateRow({ panel: true }, validPanel, offer)).toEqual([]);
  expect(
    validateRow(
      { panel: false },
      [
        {
          kind: "target",
          provider: "codex",
          model: "gpt-6.3-astra",
          options: [["reasoningEffort", "ultra"]],
        },
      ],
      offer,
    ),
  ).toEqual(["codex/gpt-6.3-astra: reasoningEffort=ultra is not offered"]);

  const split = splitModelOptions(offer.providers[2]!.models[0]!, [["thought_level", "high"]]);
  expect(split.primary?.label).toBe("Thinking");
  expect(split.primary?.value).toBe("high");
});

it("previews and applies bulk swaps and round-trips saved roster presets", () => {
  const view = buildRosterView(sampleSheet, rules, offer);
  expect(activeSheetModels(view.rows).map((item) => [item.key, item.roleCount])).toEqual([
    ["codex/gpt-6.3-astra", 3],
    ["claudeAgent/claude-opus-5-5", 1],
  ]);

  const swap = previewBulkSwap(
    view.rows,
    "codex/gpt-6.3-astra",
    { kind: "target", provider: "antigravity", model: "gemini-4-neon" },
    { kind: "auto" },
    offer,
  );
  expect(swap).toHaveLength(3);
  expect(serialiseEntry(swap[0]!.nextEntry, offer)).toBe(
    "antigravity/gemini-4-neon thought_level=high",
  );
  expect(serialiseEntry(swap[2]!.nextEntry, offer)).toBe(
    "antigravity/gemini-4-neon thought_level=xhigh",
  );

  const swapped = applyBulkSwap(view.rows, swap);
  const presetRows = capturePresetRows(swapped, offer);
  const restored = applyPresetToRows(view.rows, presetRows, offer);
  expect(buildRosterDiff(restored, offer)).toHaveLength(3);
  expect(validatePresetName("  Daily Opus  ")).toBe("Daily Opus");
  expect(validatePresetName("../bad")).toBeNull();
});
