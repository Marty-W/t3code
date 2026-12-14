import type { ServerProvider } from "@t3tools/contracts";
import { fileBasename } from "@t3tools/shared/path";
import * as DateTime from "effect/DateTime";
import { mFallback, msg, type M } from "gt-i18n";

export const MODEL_SHEET_RELATIVE_PATH = "t3/.config/t3-pstack/models.md";
export const MODEL_RULES_RELATIVE_PATH = "t3-pstack/plugins/pstack/models.json";
export const INHERIT_ALIASES = ["inherit-parent", "auto"] as const;
export type InheritAlias = (typeof INHERIT_ALIASES)[number];
export const MAX_ROSTER_PRESETS = 50;

const PRIMARY_EFFORT_OPTIONS = [
  "thought_level",
  "effort",
  "reasoningEffort",
  "reasoning_effort",
  "variant",
] as const;

const EFFORT_LABELS: Readonly<Record<string, string>> = {
  thought_level: msg("Thinking"),
  effort: msg("Effort"),
  reasoningEffort: msg("Reasoning"),
  reasoning_effort: msg("Reasoning"),
  variant: msg("Variant"),
};

const ROLE_NOTES: Readonly<Record<string, string>> = {
  "feature, refactoring": msg("Feature builds and refactoring workers"),
  "bug-fix": msg("Investigation and fix workers for bug playbooks"),
  "perf-issue": msg("Profiling and performance optimization workers"),
  hillclimb: msg("Iterative metric-driven optimization runs"),
  "judgment and prose": msg("Reviews, writing, and judgment calls"),
  "arena runners": msg("Competing multi-model runners in bakeoffs"),
  "arena cross-judge pool": msg("Independent cross-family judges for arena"),
  "swarm workers": msg("Parallel workers for routine edits and checks"),
  "interrogate reviewers": msg("Multi-model critique and review panel"),
};

const TARGET_RE = /^([A-Za-z0-9_-]+)\/([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*)$/;
const OPTION_RE = /^([A-Za-z0-9_]+)=([A-Za-z0-9._-]+)$/;
const SHEET_LINE_RE = /^([a-z][a-z ,-]*[a-z]):[ \t]*(.*?)[ \t]*$/;

export interface RosterOptionValue {
  readonly id: string;
  readonly label: string;
}

export interface RosterModelOption {
  readonly id: string;
  readonly label: string;
  readonly values: readonly RosterOptionValue[];
}

export interface RosterOfferModel {
  readonly id: string;
  readonly label: string;
  readonly options: readonly RosterModelOption[];
}

export interface RosterOfferProvider {
  readonly id: string;
  readonly label: string;
  readonly models: readonly RosterOfferModel[];
}

export interface RosterOffer {
  readonly providers: readonly RosterOfferProvider[];
}

export interface ModelRulesRole {
  readonly role: string;
  readonly tier: string;
  readonly alias?: string;
  readonly skill?: string;
}

export interface ModelRules {
  readonly tiers: Readonly<Record<string, string | readonly string[]>>;
  readonly roles: readonly ModelRulesRole[];
  readonly retired?: readonly string[];
}

export interface ParsedSheetLine {
  readonly line: number;
  readonly key: string | undefined;
  readonly value: string | undefined;
}

export type RosterEntry =
  | { readonly kind: "inherit"; readonly alias: InheritAlias }
  | {
      readonly kind: "target";
      readonly provider: string;
      readonly model: string;
      readonly options: readonly (readonly [string, string])[];
    }
  | { readonly kind: "text"; readonly text: string };

export interface RosterRow {
  readonly role: string;
  readonly alias: string | null;
  readonly key: string;
  readonly skill: string | null;
  readonly panel: boolean;
  readonly initialValue: string | null;
  readonly initialCanonical: string;
  readonly defaults: readonly string[];
  readonly entries: readonly RosterEntry[];
}

export interface RosterView {
  readonly rows: readonly RosterRow[];
  readonly budget: string | null;
  readonly sessionHook: string | null;
}

export interface RosterDiffItem {
  readonly role: string;
  readonly key: string;
  readonly before: string | null;
  readonly after: string;
}

export interface SheetDiffLine {
  readonly kind: "context" | "removed" | "added";
  readonly text: string;
}

export interface ActiveRosterModel {
  readonly key: string;
  readonly provider: string;
  readonly model: string;
  readonly roleCount: number;
  readonly entryCount: number;
  readonly roles: readonly string[];
}

export type BulkSwapEffortMode =
  | { readonly kind: "auto" }
  | { readonly kind: "explicit"; readonly value: string };

export interface BulkSwapChange {
  readonly role: string;
  readonly key: string;
  readonly entryIndex: number;
  readonly before: string;
  readonly after: string;
  readonly nextEntry: RosterEntry;
}

export interface RosterPreset {
  readonly name: string;
  readonly updatedAt: string;
  readonly rows: Readonly<Record<string, string>>;
}

export function isAgentsProject(project: {
  readonly title: string;
  readonly workspaceRoot: string;
}): boolean {
  return (
    project.title.toLowerCase() === "agents" ||
    fileBasename(project.workspaceRoot).toLowerCase() === "agents"
  );
}

function normalizeSpaces(text: string | null | undefined) {
  return String(text ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

export function roleNote(row: Pick<RosterRow, "role" | "skill">, resolve: M = mFallback): string {
  const known = ROLE_NOTES[row.role];
  if (known) return resolve(known);
  return row.skill ? resolve(msg`Used by ${{ skill: row.skill }}`) : "";
}

export function buildRosterOffer(
  providers: readonly ServerProvider[],
  resolve: M = mFallback,
): RosterOffer {
  const result: RosterOfferProvider[] = [];
  for (const provider of providers) {
    if (provider.enabled === false || provider.status !== "ready") continue;
    const models: RosterOfferModel[] = [];
    for (const model of provider.models) {
      if (model.supportsTextGeneration === false) continue;
      const options: RosterModelOption[] = [];
      for (const descriptor of model.capabilities?.optionDescriptors ?? []) {
        if (descriptor.type === "select") {
          options.push({
            id: descriptor.id,
            label: descriptor.label,
            values: descriptor.options.map((choice) => ({ id: choice.id, label: choice.label })),
          });
        } else if (descriptor.type === "boolean") {
          options.push({
            id: descriptor.id,
            label: descriptor.label,
            values: [
              { id: "true", label: resolve(msg`On`) },
              { id: "false", label: resolve(msg`Off`) },
            ],
          });
        }
      }
      models.push({ id: model.slug, label: model.name, options });
    }
    if (models.length > 0) {
      result.push({
        id: String(provider.instanceId),
        label: provider.displayName || String(provider.instanceId),
        models,
      });
    }
  }
  return { providers: result };
}

export function providerOf(offer: RosterOffer | null | undefined, id: string) {
  return offer?.providers.find((provider) => provider.id === id) ?? null;
}

export function modelOf(
  offer: RosterOffer | null | undefined,
  providerId: string,
  modelId: string,
) {
  return providerOf(offer, providerId)?.models.find((model) => model.id === modelId) ?? null;
}

export function parseModelRules(
  jsonText: string,
  resolve: M = mFallback,
):
  | { readonly ok: true; readonly rules: ModelRules }
  | { readonly ok: false; readonly error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText) as unknown;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: resolve(msg`Invalid models.json: expected an object`) };
  }
  const record = raw as Record<string, unknown>;
  if (!record.tiers || typeof record.tiers !== "object" || Array.isArray(record.tiers)) {
    return { ok: false, error: resolve(msg`Invalid models.json: missing tiers map`) };
  }
  if (!Array.isArray(record.roles)) {
    return { ok: false, error: resolve(msg`Invalid models.json: missing roles list`) };
  }
  const tiers: Record<string, string | readonly string[]> = {};
  for (const [key, value] of Object.entries(record.tiers as Record<string, unknown>)) {
    if (typeof value === "string") {
      tiers[key] = value;
    } else if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      tiers[key] = [...value];
    } else {
      return {
        ok: false,
        error: resolve(msg`Invalid models.json: tier "${{ tier: key }}" is malformed`),
      };
    }
  }
  const roles: ModelRulesRole[] = [];
  for (const item of record.roles) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: resolve(msg`Invalid models.json: role entry is malformed`) };
    }
    const roleRecord = item as Record<string, unknown>;
    if (typeof roleRecord.role !== "string" || typeof roleRecord.tier !== "string") {
      return {
        ok: false,
        error: resolve(msg`Invalid models.json: role requires string role and tier`),
      };
    }
    roles.push({
      role: roleRecord.role,
      tier: roleRecord.tier,
      ...(typeof roleRecord.alias === "string" ? { alias: roleRecord.alias } : {}),
      ...(typeof roleRecord.skill === "string" ? { skill: roleRecord.skill } : {}),
    });
  }
  const retired = Array.isArray(record.retired)
    ? record.retired.filter((item): item is string => typeof item === "string")
    : undefined;
  return {
    ok: true,
    rules: retired ? { tiers, roles, retired } : { tiers, roles },
  };
}

function parseModelSheet(markdown: string): readonly ParsedSheetLine[] {
  return markdown
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .flatMap((line, index) => {
      if (line.trim() === "" || line.startsWith("#")) return [];
      const match = SHEET_LINE_RE.exec(line);
      return [{ line: index + 1, key: match?.[1], value: match?.[2] }];
    });
}

export function parseEntryGrammar(
  text: string,
  resolve: M = mFallback,
):
  | { readonly ok: true; readonly entry: Exclude<RosterEntry, { kind: "text" }> }
  | { readonly ok: false; readonly error: string } {
  const cleaned = normalizeSpaces(text);
  if (!cleaned) return { ok: false, error: resolve(msg`Entry cannot be empty`) };
  const [target = "", ...pairs] = cleaned.split(" ");
  if ((INHERIT_ALIASES as readonly string[]).includes(target)) {
    if (pairs.length > 0) {
      return {
        ok: false,
        error: resolve(msg`"${{ entry: cleaned }}": ${{ target }} takes no options`),
      };
    }
    return { ok: true, entry: { kind: "inherit", alias: target as InheritAlias } };
  }
  const match = TARGET_RE.exec(target);
  if (!match?.[1] || !match[2]) {
    return {
      ok: false,
      error: resolve(msg`"${{ entry: cleaned }}" does not start with <provider>/<model>`),
    };
  }
  const seen = new Set<string>();
  const options: [string, string][] = [];
  for (const pair of pairs) {
    const option = OPTION_RE.exec(pair);
    if (!option?.[1] || !option[2]) {
      return {
        ok: false,
        error: resolve(msg`"${{ entry: cleaned }}": "${{ pair }}" is not <optionId>=<value>`),
      };
    }
    if (seen.has(option[1])) {
      return {
        ok: false,
        error: resolve(msg`"${{ entry: cleaned }}" sets "${{ option: option[1] }}" twice`),
      };
    }
    seen.add(option[1]);
    options.push([option[1], option[2]]);
  }
  return {
    ok: true,
    entry: { kind: "target", provider: match[1], model: match[2], options },
  };
}

export function parseEntry(text: string, offer: RosterOffer | null): RosterEntry {
  if (!offer) return { kind: "text", text };
  const parsed = parseEntryGrammar(text);
  return parsed.ok ? parsed.entry : { kind: "text", text };
}

export function serialiseEntry(entry: RosterEntry, offer?: RosterOffer | null): string {
  if (entry.kind === "text") return normalizeSpaces(entry.text);
  if (entry.kind === "inherit") return entry.alias;
  const known = (modelOf(offer, entry.provider, entry.model)?.options ?? []).map((o) => o.id);
  const byId = new Map(entry.options);
  const ids = [
    ...known.filter((id) => byId.has(id)),
    ...[...byId.keys()].filter((id) => !known.includes(id)),
  ];
  return [`${entry.provider}/${entry.model}`, ...ids.map((id) => `${id}=${byId.get(id)}`)].join(
    " ",
  );
}

function serialiseRowEntries(
  row: Pick<RosterRow, "panel" | "entries">,
  offer?: RosterOffer | null,
) {
  const parts = row.entries.map((entry) => serialiseEntry(entry, offer)).filter(Boolean);
  return row.panel ? parts.join(", ") : (parts[0] ?? "");
}

export function modelFamily(modelId: string): string {
  const slug = modelId.split("/").pop() ?? modelId;
  return /^claude-fable(?:-|$)/.test(slug) ? "claude-fable" : (slug.split("-")[0] ?? slug);
}

function isEntryRunnable(entry: RosterEntry, offer: RosterOffer | null): boolean {
  if (entry.kind !== "target") return false;
  if (!offer) return true;
  const model = modelOf(offer, entry.provider, entry.model);
  if (!model) return false;
  return entry.options.every(([id, value]) => {
    if (!OPTION_RE.test(`${id}=${value}`)) return false;
    const option = model.options.find((candidate) => candidate.id === id);
    return Boolean(option?.values.some((choice) => choice.id === value));
  });
}

function resolveTargetEntry(raw: RosterEntry) {
  if (raw.kind === "target") return raw;
  if (raw.kind === "text") {
    const parsed = parseEntryGrammar(raw.text);
    return parsed.ok && parsed.entry.kind === "target" ? parsed.entry : null;
  }
  return null;
}

export function panelFamilies(entries: readonly RosterEntry[], offer: RosterOffer | null = null) {
  const families: string[] = [];
  for (const raw of entries) {
    const entry = resolveTargetEntry(raw);
    if (!entry || (offer && !isEntryRunnable(entry, offer))) continue;
    const family = modelFamily(entry.model);
    if (family && !families.includes(family)) families.push(family);
  }
  return families;
}

export interface SplitOptionView {
  readonly id: string;
  readonly label: string;
  readonly values: readonly RosterOptionValue[];
  readonly value: string;
  readonly unknown: boolean;
  readonly valueUnknown: boolean;
}

export function splitModelOptions(
  modelOffer: RosterOfferModel | null | undefined,
  entryOptions: readonly (readonly [string, string])[] = [],
  resolve: M = mFallback,
): {
  readonly primary: SplitOptionView | null;
  readonly secondary: readonly SplitOptionView[];
} {
  const known = modelOffer?.options ?? [];
  const selected = new Map(entryOptions);
  const build = (opt: RosterModelOption, unknown: boolean): SplitOptionView => {
    const value = selected.get(opt.id) ?? "";
    const effortLabel = EFFORT_LABELS[opt.id];
    return {
      id: opt.id,
      label: effortLabel ? resolve(effortLabel) : opt.label || opt.id,
      values: opt.values,
      value,
      unknown,
      valueUnknown: value !== "" && !opt.values.some((choice) => choice.id === value),
    };
  };
  const primaryRaw =
    known.find((opt) => (PRIMARY_EFFORT_OPTIONS as readonly string[]).includes(opt.id)) ?? null;
  const primary = primaryRaw ? build(primaryRaw, false) : null;
  const knownSecondary = known.filter((opt) => opt !== primaryRaw).map((opt) => build(opt, false));
  const unknownSecondary = [...selected.keys()]
    .filter((id) => !known.some((opt) => opt.id === id))
    .map((id) => build({ id, label: id, values: [] }, true));
  return { primary, secondary: [...knownSecondary, ...unknownSecondary] };
}

export function applyTargetSelection(
  entry: RosterEntry,
  providerId: string,
  modelId: string,
  offer: RosterOffer | null,
): Exclude<RosterEntry, { kind: "text" }> {
  const model = modelOf(offer, providerId, modelId);
  if (!model) return { kind: "target", provider: providerId, model: modelId, options: [] };
  const oldOptions = entry.kind === "target" ? entry.options : [];
  const nextOptions: [string, string][] = oldOptions
    .filter(([id, value]) =>
      model.options.some(
        (known) => known.id === id && known.values.some((choice) => choice.id === value),
      ),
    )
    .map(([id, value]) => [id, value]);
  const newPrimary = model.options.find((opt) =>
    (PRIMARY_EFFORT_OPTIONS as readonly string[]).includes(opt.id),
  );
  if (newPrimary && !nextOptions.some(([id]) => id === newPrimary.id)) {
    const oldEffort = oldOptions.find(([id]) =>
      (PRIMARY_EFFORT_OPTIONS as readonly string[]).includes(id),
    );
    if (oldEffort && newPrimary.values.some((choice) => choice.id === oldEffort[1])) {
      nextOptions.push([newPrimary.id, oldEffort[1]]);
    }
  }
  return { kind: "target", provider: providerId, model: modelId, options: nextOptions };
}

export function updateEntryOption(
  entry: Extract<RosterEntry, { kind: "target" }>,
  optionId: string,
  value: string,
): Extract<RosterEntry, { kind: "target" }> {
  const filtered = entry.options.filter(([id]) => id !== optionId);
  return {
    ...entry,
    options: value ? [...filtered, [optionId, value]] : filtered,
  };
}

export function moveRosterEntry(
  entries: readonly RosterEntry[],
  fromIndex: number,
  toIndex: number,
): readonly RosterEntry[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= entries.length ||
    toIndex >= entries.length
  ) {
    return entries;
  }
  const next = [...entries];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return entries;
  next.splice(toIndex, 0, moved);
  return next;
}

export function validateRow(
  row: Pick<RosterRow, "panel">,
  entries: readonly RosterEntry[],
  offer: RosterOffer | null,
  resolve: M = mFallback,
): readonly string[] {
  const problems: string[] = [];
  if (entries.length === 0) {
    return [
      row.panel
        ? resolve(msg`Panel needs at least two model families (inherit-parent does not count)`)
        : resolve(msg`Role cannot be empty`),
    ];
  }
  if (!row.panel && entries.length > 1) {
    problems.push(resolve(msg`Takes one entry, not a list`));
  }
  const runnable: RosterEntry[] = [];
  const concreteKeys: string[] = [];
  for (const raw of entries) {
    let entry: RosterEntry = raw;
    if (raw.kind === "text") {
      if (!normalizeSpaces(raw.text)) {
        problems.push(resolve(msg`Entry cannot be empty`));
        continue;
      }
      const parsed = parseEntryGrammar(raw.text, resolve);
      if (!parsed.ok) {
        problems.push(parsed.error);
        continue;
      }
      entry = parsed.entry;
    }
    if (entry.kind === "inherit") continue;
    if (entry.kind !== "target") continue;
    const serialised = serialiseEntry(entry, offer);
    const grammarCheck = parseEntryGrammar(serialised, resolve);
    if (!grammarCheck.ok) {
      problems.push(grammarCheck.error);
      continue;
    }
    concreteKeys.push(serialised);
    if (!offer) {
      runnable.push(entry);
      continue;
    }
    const target = `${entry.provider}/${entry.model}`;
    const provider = providerOf(offer, entry.provider);
    if (!provider) {
      problems.push(
        resolve(msg`${{ target }}: provider "${{ provider: entry.provider }}" is not offered`),
      );
      continue;
    }
    const model = provider.models.find((candidate) => candidate.id === entry.model);
    if (!model) {
      problems.push(resolve(msg`${{ target }}: model "${{ model: entry.model }}" is not offered`));
      continue;
    }
    let bad = false;
    for (const [id, value] of entry.options) {
      const option = model.options.find((candidate) => candidate.id === id);
      if (!option) {
        problems.push(resolve(msg`${{ target }}: option "${{ option: id }}" is not offered`));
        bad = true;
      } else if (!option.values.some((choice) => choice.id === value)) {
        problems.push(resolve(msg`${{ target }}: ${{ option: `${id}=${value}` }} is not offered`));
        bad = true;
      }
    }
    if (!bad) runnable.push(entry);
  }
  if (row.panel) {
    if (new Set(concreteKeys).size < concreteKeys.length) {
      problems.push(resolve(msg`Lists the same target twice`));
    }
    const families = panelFamilies(runnable);
    if (families.length < 2) {
      problems.push(
        resolve(
          msg`Panel needs at least two model families, got ${{ families: families.join(", ") || "none" }}`,
        ),
      );
    }
  }
  return problems;
}

export function buildRosterView(
  markdown: string,
  rules: ModelRules,
  offer: RosterOffer | null,
): RosterView {
  const parsed = parseModelSheet(markdown);
  const rows: RosterRow[] = rules.roles.map((spec) => {
    const tierDefault = rules.tiers[spec.tier];
    const defaults = Array.isArray(tierDefault)
      ? [...tierDefault]
      : typeof tierDefault === "string"
        ? [tierDefault]
        : [];
    const panel = Array.isArray(tierDefault);
    const line =
      parsed.find((item) => item.key === spec.role) ??
      (spec.alias ? parsed.find((item) => item.key === spec.alias) : undefined);
    const initialValue = line?.value ?? null;
    const rawParts =
      initialValue === null
        ? defaults
        : initialValue.trim() === ""
          ? [""]
          : panel
            ? initialValue.split(",").map((part) => part.trim())
            : [initialValue.trim()];
    const entries = rawParts.map((part) => parseEntry(part, offer));
    const initialCanonical = serialiseRowEntries({ panel, entries }, offer);
    return {
      role: spec.role,
      alias: spec.alias ?? null,
      key: line?.key ?? spec.role,
      skill: spec.skill ?? null,
      panel,
      initialValue,
      initialCanonical,
      defaults,
      entries,
    };
  });
  return {
    rows,
    budget: markdown.match(/^#\s*budget:\s*(.*?)\s*$/m)?.[1] ?? null,
    sessionHook: parsed.find((item) => item.key === "session hook")?.value ?? null,
  };
}

export function buildRosterDiff(
  rows: readonly RosterRow[],
  offer?: RosterOffer | null,
): readonly RosterDiffItem[] {
  const diffs: RosterDiffItem[] = [];
  for (const row of rows) {
    const after = serialiseRowEntries(row, offer);
    if (after !== row.initialCanonical) {
      diffs.push({
        role: row.role,
        key: row.key,
        before: row.initialValue ?? row.initialCanonical,
        after,
      });
    }
  }
  return diffs;
}

export function applyRosterEdits(
  originalMarkdown: string,
  rows: readonly RosterRow[],
  offer?: RosterOffer | null,
): { readonly markdown: string; readonly diffs: readonly RosterDiffItem[] } {
  const diffs = buildRosterDiff(rows, offer);
  if (diffs.length === 0) return { markdown: originalMarkdown, diffs };
  const lines = originalMarkdown.split("\n");
  const parsed = parseModelSheet(originalMarkdown);
  const byRole = new Map(rows.map((row) => [row.role, row]));
  const removeIndices = new Set<number>();
  for (const diff of diffs) {
    const row = byRole.get(diff.role);
    const matches = parsed.filter(
      (item) => item.key === diff.role || (row?.alias !== null && item.key === row?.alias),
    );
    const existing = matches[0];
    if (existing) {
      const idx = existing.line - 1;
      const cr = lines[idx]?.endsWith("\r") ? "\r" : "";
      lines[idx] = `${existing.key}: ${diff.after}${cr}`;
      for (const duplicate of matches.slice(1)) {
        removeIndices.add(duplicate.line - 1);
      }
    } else {
      const insertAt = lines.at(-1) === "" ? lines.length - 1 : lines.length;
      lines.splice(insertAt, 0, `${diff.role}: ${diff.after}`);
    }
  }
  const finalLines =
    removeIndices.size > 0 ? lines.filter((_, idx) => !removeIndices.has(idx)) : lines;
  return { markdown: finalLines.join("\n"), diffs };
}

export function buildSheetLineDiff(
  beforeMarkdown: string,
  afterMarkdown: string,
): readonly SheetDiffLine[] {
  const before = beforeMarkdown.replace(/\r\n/g, "\n").split("\n");
  const after = afterMarkdown.replace(/\r\n/g, "\n").split("\n");
  if (before.at(-1) === "" && after.at(-1) === "") {
    before.pop();
    after.pop();
  }
  const m = before.length;
  const n = after.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      row[j] = before[i] === after[j] ? nextRow[j + 1]! + 1 : Math.max(nextRow[j]!, row[j + 1]!);
    }
  }
  const result: SheetDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (before[i] === after[j]) {
      result.push({ kind: "context", text: before[i]! });
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      result.push({ kind: "removed", text: before[i]! });
      i += 1;
    } else {
      result.push({ kind: "added", text: after[j]! });
      j += 1;
    }
  }
  while (i < m) {
    result.push({ kind: "removed", text: before[i]! });
    i += 1;
  }
  while (j < n) {
    result.push({ kind: "added", text: after[j]! });
    j += 1;
  }
  return result;
}

export function activeSheetModels(rows: readonly RosterRow[]): readonly ActiveRosterModel[] {
  const map = new Map<
    string,
    {
      key: string;
      provider: string;
      model: string;
      roleCount: number;
      entryCount: number;
      roles: string[];
    }
  >();
  for (const row of rows) {
    const seen = new Set<string>();
    for (const raw of row.entries) {
      const entry = resolveTargetEntry(raw);
      if (!entry) continue;
      const key = `${entry.provider}/${entry.model}`;
      let rec = map.get(key);
      if (!rec) {
        rec = {
          key,
          provider: entry.provider,
          model: entry.model,
          roleCount: 0,
          entryCount: 0,
          roles: [],
        };
        map.set(key, rec);
      }
      rec.entryCount += 1;
      if (!seen.has(key)) {
        seen.add(key);
        rec.roleCount += 1;
        rec.roles.push(row.role);
      }
    }
  }
  return [...map.values()].sort((a, b) => b.roleCount - a.roleCount || a.key.localeCompare(b.key));
}

function sourcePrimaryEffortValue(entry: RosterEntry, offer: RosterOffer | null) {
  if (entry.kind !== "target") return "";
  const model = modelOf(offer, entry.provider, entry.model);
  if (model) {
    const split = splitModelOptions(model, entry.options);
    if (split.primary) return split.primary.value;
  }
  return (
    entry.options.find(([id]) => (PRIMARY_EFFORT_OPTIONS as readonly string[]).includes(id))?.[1] ??
    ""
  );
}

function swapEntryTarget(
  entry: RosterEntry,
  target:
    | { readonly kind: "inherit"; readonly alias: InheritAlias }
    | { readonly kind: "target"; readonly provider: string; readonly model: string },
  effortMode: BulkSwapEffortMode = { kind: "auto" },
  offer: RosterOffer | null = null,
): Exclude<RosterEntry, { kind: "text" }> {
  if (target.kind === "inherit") return { kind: "inherit", alias: target.alias };
  const model = modelOf(offer, target.provider, target.model);
  if (!model) {
    return { kind: "target", provider: target.provider, model: target.model, options: [] };
  }
  const primary =
    model.options.find((opt) => (PRIMARY_EFFORT_OPTIONS as readonly string[]).includes(opt.id)) ??
    null;
  const oldOptions = entry.kind === "target" ? entry.options : [];
  const nextOptions: [string, string][] = oldOptions
    .filter(([id, value]) => {
      if ((PRIMARY_EFFORT_OPTIONS as readonly string[]).includes(id)) return false;
      return model.options.some(
        (known) => known.id === id && known.values.some((choice) => choice.id === value),
      );
    })
    .map(([id, value]) => [id, value]);
  const canSet = (value: string) =>
    Boolean(primary && value && primary.values.some((choice) => choice.id === value));
  if (primary) {
    if (effortMode.kind === "auto") {
      const value = sourcePrimaryEffortValue(entry, offer);
      if (canSet(value)) nextOptions.push([primary.id, value]);
    } else if (canSet(effortMode.value)) {
      nextOptions.push([primary.id, effortMode.value]);
    }
  }
  return { kind: "target", provider: target.provider, model: target.model, options: nextOptions };
}

export function previewBulkSwap(
  rows: readonly RosterRow[],
  sourceKey: string,
  target:
    | { readonly kind: "inherit"; readonly alias: InheritAlias }
    | { readonly kind: "target"; readonly provider: string; readonly model: string },
  effortMode: BulkSwapEffortMode = { kind: "auto" },
  offer: RosterOffer | null = null,
): readonly BulkSwapChange[] {
  if (!sourceKey) return [];
  const changes: BulkSwapChange[] = [];
  for (const row of rows) {
    for (const [entryIndex, raw] of row.entries.entries()) {
      const entry = resolveTargetEntry(raw);
      if (!entry || `${entry.provider}/${entry.model}` !== sourceKey) continue;
      const nextEntry = swapEntryTarget(entry, target, effortMode, offer);
      const before = serialiseEntry(entry, offer);
      const after = serialiseEntry(nextEntry, offer);
      if (after === before) continue;
      changes.push({ role: row.role, key: row.key, entryIndex, before, after, nextEntry });
    }
  }
  return changes;
}

export function applyBulkSwap(
  rows: readonly RosterRow[],
  changes: readonly BulkSwapChange[],
): readonly RosterRow[] {
  if (changes.length === 0) return rows;
  const byRole = new Map<string, Map<number, RosterEntry>>();
  for (const change of changes) {
    let entries = byRole.get(change.role);
    if (!entries) {
      entries = new Map();
      byRole.set(change.role, entries);
    }
    entries.set(change.entryIndex, change.nextEntry);
  }
  return rows.map((row) => {
    const updates = byRole.get(row.role);
    if (!updates) return row;
    return {
      ...row,
      entries: row.entries.map((entry, index) => updates.get(index) ?? entry),
    };
  });
}

export function capturePresetRows(
  rows: readonly RosterRow[],
  offer: RosterOffer | null = null,
): Readonly<Record<string, string>> {
  const captured: Record<string, string> = {};
  for (const row of rows) {
    const line = serialiseRowEntries(row, offer);
    if (line) captured[row.role] = line;
  }
  return captured;
}

export function applyPresetToRows(
  rows: readonly RosterRow[],
  presetRows: Readonly<Record<string, string>>,
  offer: RosterOffer | null = null,
): readonly RosterRow[] {
  return rows.map((row) => {
    const rawValue =
      (Object.hasOwn(presetRows, row.role) ? presetRows[row.role] : undefined) ??
      (row.alias && Object.hasOwn(presetRows, row.alias) ? presetRows[row.alias] : undefined);
    if (typeof rawValue !== "string") return row;
    const parts = row.panel
      ? rawValue
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean)
      : rawValue.trim()
        ? [rawValue.trim()]
        : [];
    return {
      ...row,
      entries: parts.map((part) => parseEntry(part, offer)),
    };
  });
}

export function validatePresetName(raw: string): string | null {
  const name = raw.trim();
  if (!name || name.length > 80) return null;
  if (name === "." || name === "..") return null;
  if (/[/\\?#\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

function sortRosterPresets(presets: readonly RosterPreset[]): readonly RosterPreset[] {
  return [...presets].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function parseRosterPresets(raw: unknown): readonly RosterPreset[] {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const valid: RosterPreset[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (
      typeof record.name === "string" &&
      typeof record.updatedAt === "string" &&
      record.rows &&
      typeof record.rows === "object" &&
      !Array.isArray(record.rows)
    ) {
      const rows = Object.fromEntries(
        Object.entries(record.rows as Record<string, unknown>).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      );
      valid.push({ name: record.name, updatedAt: record.updatedAt, rows });
    }
  }
  return sortRosterPresets(valid);
}

export function upsertRosterPreset(
  current: readonly RosterPreset[],
  rawName: string,
  rows: Readonly<Record<string, string>>,
  updatedAt: string = DateTime.formatIso(DateTime.nowUnsafe()),
): readonly RosterPreset[] {
  const name = validatePresetName(rawName);
  if (!name) return current;
  const next: RosterPreset = { name, updatedAt, rows };
  return sortRosterPresets([
    next,
    ...current.filter((item) => item.name.toLowerCase() !== name.toLowerCase()),
  ]).slice(0, MAX_ROSTER_PRESETS);
}

export function removeRosterPreset(
  current: readonly RosterPreset[],
  name: string,
): readonly RosterPreset[] {
  return current.filter((item) => item.name !== name);
}

export function buildLandModelRosterPrompt() {
  return [
    `Review and land the updated \`${MODEL_SHEET_RELATIVE_PATH}\` model sheet in \`~/agents\`.`,
    "Run `just check`, commit only `t3/.config/t3-pstack/models.md`, and push `main` with `AGENTS_LAND=1 git push origin main`.",
  ].join("\n\n");
}
