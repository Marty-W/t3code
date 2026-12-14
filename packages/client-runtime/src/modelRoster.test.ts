import { describe, expect, it } from "vite-plus/test";
import { mFallback, type M } from "gt-i18n";
import {
  activeSheetModels,
  applyBulkSwap,
  applyPresetToRows,
  applyRosterEdits,
  applyTargetSelection,
  buildLandModelRosterPrompt,
  buildRosterDiff,
  buildRosterView,
  buildSheetLineDiff,
  capturePresetRows,
  isAgentsProject,
  MAX_ROSTER_PRESETS,
  modelFamily,
  moveRosterEntry,
  panelFamilies,
  parseEntryGrammar,
  parseModelRules,
  parseRosterPresets,
  previewBulkSwap,
  removeRosterPreset,
  roleNote,
  serialiseEntry,
  splitModelOptions,
  upsertRosterPreset,
  validatePresetName,
  validateRow,
  type ModelRules,
  type RosterEntry,
  type RosterOffer,
  type RosterPreset,
} from "./modelRoster.ts";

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

describe("modelRoster", () => {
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
            entries: [
              applyTargetSelection(row.entries[0]!, "claudeAgent", "claude-opus-5-5", offer),
            ],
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

    const lineDiff = buildSheetLineDiff(sampleSheet, edited.markdown);
    expect(lineDiff).toContainEqual({
      kind: "removed",
      text: "feature, refactoring: codex/gpt-6.3-astra reasoningEffort=high",
    });
    expect(lineDiff).toContainEqual({
      kind: "added",
      text: "feature, refactoring: claudeAgent/claude-opus-5-5 effort=high",
    });
    expect(lineDiff).toContainEqual({
      kind: "added",
      text: "bug-fix: inherit-parent",
    });
    expect(lineDiff).toContainEqual({
      kind: "context",
      text: "session hook: off",
    });
  });

  it("validates models.json shape at the parse boundary", () => {
    expect(parseModelRules(JSON.stringify(rules))).toEqual({ ok: true, rules });
    expect(parseModelRules("{broken").ok).toBe(false);
    expect(parseModelRules("[]").ok).toBe(false);
    expect(parseModelRules(JSON.stringify({ tiers: {}, roles: "bad" })).ok).toBe(false);
    expect(parseModelRules(JSON.stringify({ tiers: { bad: 123 }, roles: [] })).ok).toBe(false);
  });

  it("validates single roles, panel multi-family rules, catalog options, and custom resolver", () => {
    expect(modelFamily("claude-fable-5-2")).toBe("claude-fable");
    expect(modelFamily("claude-opus-5-5")).toBe("claude");
    expect(parseEntryGrammar("inherit-parent effort=high").ok).toBe(false);

    const singleFamilyPanel: readonly RosterEntry[] = [
      { kind: "target", provider: "codex", model: "gpt-6.3-astra", options: [] },
      { kind: "inherit", alias: "inherit-parent" },
    ];
    expect(panelFamilies(singleFamilyPanel, offer)).toEqual(["gpt"]);
    expect(validateRow({ panel: true }, singleFamilyPanel, offer)[0]).toContain(
      "at least two model families",
    );

    const validPanel: readonly RosterEntry[] = [
      {
        kind: "target",
        provider: "codex",
        model: "gpt-6.3-astra",
        options: [["reasoningEffort", "xhigh"]],
      },
      {
        kind: "target",
        provider: "antigravity",
        model: "gemini-4-neon",
        options: [["thought_level", "high"]],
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

    const customResolver = ((message) => `[i18n] ${mFallback(message)}`) as M;
    expect(validateRow({ panel: false }, [], offer, customResolver)).toEqual([
      "[i18n] Role cannot be empty",
    ]);
    expect(roleNote({ role: "custom", skill: "arena" }, customResolver)).toBe(
      "[i18n] Used by arena",
    );

    const split = splitModelOptions(offer.providers[2]!.models[0]!, [["thought_level", "high"]]);
    expect(split.primary?.label).toBe("Thinking");
    expect(split.primary?.value).toBe("high");
  });

  it("previews and applies bulk swaps with auto and explicit effort modes", () => {
    const view = buildRosterView(sampleSheet, rules, offer);
    expect(activeSheetModels(view.rows).map((item) => [item.key, item.roleCount])).toEqual([
      ["codex/gpt-6.3-astra", 3],
      ["claudeAgent/claude-opus-5-5", 1],
    ]);

    const autoSwap = previewBulkSwap(
      view.rows,
      "codex/gpt-6.3-astra",
      { kind: "target", provider: "antigravity", model: "gemini-4-neon" },
      { kind: "auto" },
      offer,
    );
    expect(autoSwap).toHaveLength(3);
    expect(serialiseEntry(autoSwap[0]!.nextEntry, offer)).toBe(
      "antigravity/gemini-4-neon thought_level=high",
    );
    expect(serialiseEntry(autoSwap[2]!.nextEntry, offer)).toBe(
      "antigravity/gemini-4-neon thought_level=xhigh",
    );

    const explicitSwap = previewBulkSwap(
      view.rows,
      "codex/gpt-6.3-astra",
      { kind: "target", provider: "antigravity", model: "gemini-4-neon" },
      { kind: "explicit", value: "high" },
      offer,
    );
    expect(explicitSwap.every((change) => change.after.endsWith("thought_level=high"))).toBe(true);

    const swapped = applyBulkSwap(view.rows, autoSwap);
    expect(buildRosterDiff(swapped, offer)).toHaveLength(3);
  });

  it("parses, upserts, removes, and applies roster presets", () => {
    const view = buildRosterView(sampleSheet, rules, offer);
    const swap = previewBulkSwap(
      view.rows,
      "codex/gpt-6.3-astra",
      { kind: "target", provider: "antigravity", model: "gemini-4-neon" },
      { kind: "auto" },
      offer,
    );
    const swapped = applyBulkSwap(view.rows, swap);
    const presetRows = capturePresetRows(swapped, offer);

    const saved = upsertRosterPreset([], "  Daily Neon  ", presetRows, "2026-04-01T10:00:00.000Z");
    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toBe("Daily Neon");

    const updated = upsertRosterPreset(saved, "daily neon", presetRows, "2026-04-02T10:00:00.000Z");
    expect(updated).toHaveLength(1);
    expect(updated[0]?.name).toBe("daily neon");

    const parsed = parseRosterPresets(JSON.stringify([...updated, { bad: true }]));
    expect(parsed).toEqual(updated);
    expect(parseRosterPresets("not-json")).toEqual([]);

    const restored = applyPresetToRows(view.rows, parsed[0]!.rows, offer);
    expect(buildRosterDiff(restored, offer)).toHaveLength(3);

    expect(removeRosterPreset(updated, "daily neon")).toEqual([]);
    expect(validatePresetName("  Daily Opus  ")).toBe("Daily Opus");
    expect(validatePresetName("../bad")).toBeNull();

    let many: readonly RosterPreset[] = [];
    for (let i = 0; i < MAX_ROSTER_PRESETS + 5; i += 1) {
      many = upsertRosterPreset(
        many,
        `Preset ${i}`,
        presetRows,
        `2026-04-01T00:00:${String(i).padStart(2, "0")}.000Z`,
      );
    }
    expect(many).toHaveLength(MAX_ROSTER_PRESETS);
  });

  it("reorders panel entries and identifies agents projects", () => {
    const entries: readonly RosterEntry[] = [
      { kind: "inherit", alias: "inherit-parent" },
      { kind: "inherit", alias: "auto" },
    ];
    expect(moveRosterEntry(entries, 0, 1)).toEqual([entries[1], entries[0]]);
    expect(moveRosterEntry(entries, 0, 5)).toBe(entries);

    expect(isAgentsProject({ title: "Agents", workspaceRoot: "/work/other" })).toBe(true);
    expect(isAgentsProject({ title: "My repo", workspaceRoot: "/home/martin/agents" })).toBe(true);
    expect(isAgentsProject({ title: "t3code", workspaceRoot: "/home/martin/t3code" })).toBe(false);
    expect(buildLandModelRosterPrompt()).toContain("t3/.config/t3-pstack/models.md");
  });
});
