import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  applyBulkSwap,
  applyPresetToRows,
  applyRosterEdits,
  applyTargetSelection,
  buildLandModelRosterPrompt,
  buildRosterDiff,
  buildRosterOffer,
  buildRosterView,
  capturePresetRows,
  INHERIT_ALIASES,
  isAgentsProject,
  MODEL_RULES_RELATIVE_PATH,
  MODEL_SHEET_RELATIVE_PATH,
  modelOf,
  moveRosterEntry,
  panelFamilies,
  parseEntry,
  parseModelRules,
  providerOf,
  roleNote,
  splitModelOptions,
  updateEntryOption,
  validateRow,
  type InheritAlias,
  type ModelRules,
  type RosterEntry,
  type RosterOffer,
  type RosterRow,
  type SplitOptionView,
} from "@t3tools/client-runtime/model-roster";
import type {
  EnvironmentId,
  ProjectId,
  ProjectReadFileResult,
  ServerProvider,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var, part, plural } from "gt-react";
import {
  AlertCircleIcon,
  ArrowDownIcon,
  ArrowLeftRightIcon,
  ArrowUpIcon,
  FileDiffIcon,
  FolderSearchIcon,
  GitCommitHorizontalIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  ServerOffIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { newDraftId, newThreadId } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { useEnvironmentProviders, useEnvironments } from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { reviewEnvironment } from "../../state/review";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildDraftThreadRouteParams } from "../../threadRoutes";
import { DEFAULT_INTERACTION_MODE } from "../../types";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Spinner } from "../ui/spinner";
import {
  ModelRosterBulkSwapDialog,
  ModelRosterDiffDialog,
  ModelRosterPresetsPopover,
} from "./ModelRosterDialogs";
import { useModelRosterPresets } from "./modelRosterPresets";
import { useOptionalSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const OPTION_DEFAULT_VALUE = "__default__";

interface LoadedRoster {
  readonly key: string;
  readonly markdown: string;
  readonly rules: ModelRules;
  readonly budget: string | null;
  readonly sessionHook: string | null;
  readonly rows: readonly RosterRow[];
}

export interface AgentsProjectTarget {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly project: {
    readonly id: ProjectId;
    readonly title: string;
    readonly workspaceRoot: string;
  };
}

function encodeEntryMode(entry: RosterEntry): string {
  if (entry.kind === "inherit") return `inherit:${entry.alias}`;
  if (entry.kind === "target") return `provider:${entry.provider}`;
  return "raw";
}

function OptionSelect({
  option,
  disabled,
  onChange,
}: {
  readonly option: SplitOptionView;
  readonly disabled: boolean;
  readonly onChange: (nextValue: string) => void;
}) {
  const gt = useGT();
  const selectValue = option.value || OPTION_DEFAULT_VALUE;
  const currentLabel =
    option.value === ""
      ? gt`Default`
      : (option.values.find((choice) => choice.id === option.value)?.label ?? option.value);

  return (
    <Select
      value={selectValue}
      disabled={disabled}
      onValueChange={(next) => {
        if (next === null || next === OPTION_DEFAULT_VALUE) {
          onChange("");
        } else {
          onChange(next);
        }
      }}
    >
      <SelectTrigger
        size="compact"
        className="w-32 shrink-0"
        aria-label={option.label}
        aria-invalid={option.unknown || option.valueUnknown || undefined}
      >
        <SelectValue>{`${option.label}: ${currentLabel}`}</SelectValue>
      </SelectTrigger>
      <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false}>
        <SelectItem value={OPTION_DEFAULT_VALUE}>
          <T>Default</T>
        </SelectItem>
        {option.values.map((choice) => (
          <SelectItem key={choice.id} value={choice.id}>
            {choice.label}
          </SelectItem>
        ))}
        {option.valueUnknown ? (
          <SelectItem value={option.value}>{`${option.value} (?)`}</SelectItem>
        ) : null}
      </SelectPopup>
    </Select>
  );
}

function RosterSeatControls({
  role,
  entry,
  index,
  entryCount,
  panel,
  offer,
  disabled,
  onUpdate,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  readonly role: string;
  readonly entry: RosterEntry;
  readonly index: number;
  readonly entryCount: number;
  readonly panel: boolean;
  readonly offer: RosterOffer;
  readonly disabled: boolean;
  readonly onUpdate: (next: RosterEntry) => void;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onRemove: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const modeValue = encodeEntryMode(entry);
  const activeProvider = entry.kind === "target" ? providerOf(offer, entry.provider) : null;
  const activeModel = entry.kind === "target" ? modelOf(offer, entry.provider, entry.model) : null;
  const split =
    entry.kind === "target"
      ? splitModelOptions(activeModel, entry.options, messages)
      : { primary: null, secondary: [] };

  const providerTriggerLabel =
    entry.kind === "inherit"
      ? entry.alias
      : entry.kind === "target"
        ? (activeProvider?.label ?? entry.provider)
        : gt`Raw entry`;

  const handleModeChange = (nextMode: string | null) => {
    if (!nextMode || nextMode === "raw") return;
    if (nextMode.startsWith("inherit:")) {
      const alias = nextMode.slice("inherit:".length);
      if ((INHERIT_ALIASES as readonly string[]).includes(alias)) {
        onUpdate({ kind: "inherit", alias: alias as InheritAlias });
      }
      return;
    }
    if (nextMode.startsWith("provider:")) {
      const providerId = nextMode.slice("provider:".length);
      const nextProvider = providerOf(offer, providerId);
      const nextModelId =
        entry.kind === "target" &&
        entry.provider === providerId &&
        nextProvider?.models.some((model) => model.id === entry.model)
          ? entry.model
          : (nextProvider?.models[0]?.id ?? "");
      if (nextModelId) {
        onUpdate(applyTargetSelection(entry, providerId, nextModelId, offer));
      }
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={modeValue} disabled={disabled} onValueChange={handleModeChange}>
        <SelectTrigger
          size="compact"
          className="w-40 shrink-0"
          aria-label={gt`${{ role }} provider`}
          aria-invalid={entry.kind === "target" && !activeProvider ? true : undefined}
        >
          <SelectValue>{providerTriggerLabel}</SelectValue>
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false}>
          <SelectGroup>
            <SelectGroupLabel>
              <T>Inherit</T>
            </SelectGroupLabel>
            {INHERIT_ALIASES.map((alias) => (
              <SelectItem key={alias} value={`inherit:${alias}`}>
                <span className="font-mono text-xs">{alias}</span>
              </SelectItem>
            ))}
          </SelectGroup>
          {offer.providers.length > 0 ? (
            <>
              <SelectSeparator />
              <SelectGroup>
                <SelectGroupLabel>
                  <T>Providers</T>
                </SelectGroupLabel>
                {offer.providers.map((provider) => (
                  <SelectItem key={provider.id} value={`provider:${provider.id}`}>
                    {provider.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </>
          ) : null}
          {entry.kind === "target" && !activeProvider ? (
            <SelectItem value={`provider:${entry.provider}`}>{entry.provider}</SelectItem>
          ) : null}
          {entry.kind === "text" ? (
            <SelectItem value="raw">
              <T>Raw entry</T>
            </SelectItem>
          ) : null}
        </SelectPopup>
      </Select>

      {entry.kind === "target" ? (
        <>
          <Select
            value={entry.model}
            disabled={disabled}
            onValueChange={(nextModelId) => {
              if (!nextModelId) return;
              onUpdate(applyTargetSelection(entry, entry.provider, nextModelId, offer));
            }}
          >
            <SelectTrigger
              size="compact"
              className="min-w-48 flex-1 sm:max-w-72"
              aria-label={gt`${{ role }} model`}
              aria-invalid={!activeModel || undefined}
            >
              <SelectValue>{activeModel?.label ?? entry.model}</SelectValue>
            </SelectTrigger>
            <SelectPopup
              alignItemWithTrigger={false}
              matchTriggerWidth={false}
              className="max-h-72"
            >
              {(activeProvider?.models ?? []).map((model) => (
                <SelectItem key={model.id} value={model.id}>
                  <div className="flex flex-col">
                    <span className="text-sm">{model.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">{model.id}</span>
                  </div>
                </SelectItem>
              ))}
              {!activeModel ? (
                <SelectItem value={entry.model}>
                  <span className="font-mono text-xs">{entry.model}</span>
                </SelectItem>
              ) : null}
            </SelectPopup>
          </Select>

          {split.primary ? (
            <OptionSelect
              option={split.primary}
              disabled={disabled}
              onChange={(nextValue) =>
                onUpdate(updateEntryOption(entry, split.primary!.id, nextValue))
              }
            />
          ) : null}

          {split.secondary.map((option) => (
            <OptionSelect
              key={option.id}
              option={option}
              disabled={disabled}
              onChange={(nextValue) => onUpdate(updateEntryOption(entry, option.id, nextValue))}
            />
          ))}
        </>
      ) : entry.kind === "text" ? (
        <div className="min-w-48 flex-1">
          <Input
            size="compact"
            font="mono"
            disabled={disabled}
            value={entry.text}
            aria-label={gt`${{ role }} raw entry`}
            onChange={(event) => onUpdate({ kind: "text", text: event.target.value })}
            onBlur={() => {
              const parsed = parseEntry(entry.text, offer);
              if (parsed.kind !== "text") onUpdate(parsed);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                const parsed = parseEntry(entry.text, offer);
                if (parsed.kind !== "text") onUpdate(parsed);
              }
            }}
          />
        </div>
      ) : null}

      {panel ? (
        <div className="ms-auto flex shrink-0 items-center gap-0.5">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            disabled={disabled || index === 0}
            aria-label={gt`Move seat up`}
            onClick={onMoveUp}
          >
            <ArrowUpIcon className="size-3.5" />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            disabled={disabled || index === entryCount - 1}
            aria-label={gt`Move seat down`}
            onClick={onMoveDown}
          >
            <ArrowDownIcon className="size-3.5" />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-destructive"
            disabled={disabled || entryCount <= 1}
            aria-label={gt`Remove seat`}
            onClick={onRemove}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function RosterRoleRow({
  row,
  offer,
  changed,
  problems,
  disabled,
  onUpdateEntry,
  onMoveEntry,
  onAddSeat,
  onRemoveSeat,
}: {
  readonly row: RosterRow;
  readonly offer: RosterOffer;
  readonly changed: boolean;
  readonly problems: readonly string[];
  readonly disabled: boolean;
  readonly onUpdateEntry: (index: number, next: RosterEntry) => void;
  readonly onMoveEntry: (fromIndex: number, toIndex: number) => void;
  readonly onAddSeat: () => void;
  readonly onRemoveSeat: (index: number) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const note = roleNote(row, messages);
  const families = row.panel ? panelFamilies(row.entries, offer) : [];
  const displayedEntries: readonly RosterEntry[] =
    !row.panel && row.entries.length === 0 ? [{ kind: "text", text: "" }] : row.entries;
  const seatSlots = displayedEntries.map((entry, position) => ({
    entry,
    position,
    slotKey: `${row.role}:seat-${position}`,
  }));

  return (
    <div data-slot="settings-row" className="space-y-3 px-3 py-3.5 sm:px-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium text-foreground">{row.role}</h3>
            {changed ? (
              <Badge variant="info" size="sm">
                <T>Modified</T>
              </Badge>
            ) : null}
          </div>
          {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
        </div>
        {row.panel ? (
          <Badge variant={families.length < 2 ? "warning" : "secondary"} size="sm">
            {gt`${plural(
              { count: families.length },
              {
                one: part`${{ count: families.length }} family`,
                other: part`${{ count: families.length }} families`,
              },
            )}`}
          </Badge>
        ) : null}
      </div>

      <div className="space-y-2">
        {seatSlots.map(({ entry, position, slotKey }) => (
          <RosterSeatControls
            key={slotKey}
            role={row.role}
            entry={entry}
            index={position}
            entryCount={displayedEntries.length}
            panel={row.panel}
            offer={offer}
            disabled={disabled}
            onUpdate={(next) => onUpdateEntry(position, next)}
            onMoveUp={() => onMoveEntry(position, position - 1)}
            onMoveDown={() => onMoveEntry(position, position + 1)}
            onRemove={() => onRemoveSeat(position)}
          />
        ))}
      </div>

      {row.panel ? (
        <div>
          <Button size="xs" variant="outline" disabled={disabled} onClick={onAddSeat}>
            <PlusIcon className="size-3.5" />
            <span>
              <T>Add seat</T>
            </span>
          </Button>
        </div>
      ) : null}

      {problems.length > 0 ? (
        <div role="alert" className="space-y-1">
          {problems.map((problem) => (
            <p key={problem} className="text-xs text-destructive-foreground">
              {problem}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ModelRosterEmptyView({
  reason,
}: {
  readonly reason: "no-environment" | "no-agents-project";
}) {
  if (reason === "no-environment") {
    return (
      <SettingsPageContainer>
        <Empty size="compact">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ServerOffIcon />
            </EmptyMedia>
            <EmptyTitle>
              <T>No environment connected</T>
            </EmptyTitle>
            <EmptyDescription>
              <T>Connect an environment with your agents repository to edit the model roster.</T>
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </SettingsPageContainer>
    );
  }

  return (
    <SettingsPageContainer>
      <Empty size="compact">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderSearchIcon />
          </EmptyMedia>
          <EmptyTitle>
            <T>Agents project not found</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>
              Add your <code>~/agents</code> repository as a project to edit{" "}
              <code>t3/.config/t3-pstack/models.md</code>.
            </T>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </SettingsPageContainer>
  );
}

export function ModelRosterEditorView({
  target,
  targets,
  providers,
  sheetFile,
  sheetError,
  rulesFile,
  rulesError,
  canWritePermission,
  gitHasUncommittedSheet,
  onSelectEnvironment,
  onWriteSheet,
  onReload,
}: {
  readonly target: AgentsProjectTarget;
  readonly targets: readonly AgentsProjectTarget[];
  readonly providers: readonly ServerProvider[];
  readonly sheetFile: ProjectReadFileResult | null;
  readonly sheetError: string | null;
  readonly rulesFile: ProjectReadFileResult | null;
  readonly rulesError: string | null;
  readonly canWritePermission: boolean;
  readonly gitHasUncommittedSheet: boolean;
  readonly onSelectEnvironment: (environmentId: EnvironmentId) => void;
  readonly onWriteSheet: (markdown: string) => Promise<string | null>;
  readonly onReload: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const searchable = useSearchableSetting();
  const { environmentId, project } = target;
  const offer = buildRosterOffer(providers, messages);
  const { presets, savePreset, deletePreset } = useModelRosterPresets();

  let loaded: LoadedRoster | null = null;
  let loadError: string | null = sheetError ?? rulesError;
  if (!loadError && sheetFile && rulesFile) {
    if (sheetFile.exists === false) {
      loadError = gt`${{ path: MODEL_SHEET_RELATIVE_PATH }} was not found in the agents project.`;
    } else if (sheetFile.truncated) {
      loadError = gt`${{ path: MODEL_SHEET_RELATIVE_PATH }} is too large to edit safely here.`;
    } else if (rulesFile.exists === false) {
      loadError = gt`${{ path: MODEL_RULES_RELATIVE_PATH }} was not found in the agents project.`;
    } else if (rulesFile.truncated) {
      loadError = gt`${{ path: MODEL_RULES_RELATIVE_PATH }} is too large to parse safely here.`;
    } else {
      const parsedRules = parseModelRules(rulesFile.contents, messages);
      if (!parsedRules.ok) {
        loadError = parsedRules.error;
      } else {
        const view = buildRosterView(sheetFile.contents, parsedRules.rules, offer);
        const key = `${environmentId}:${project.workspaceRoot}:${sheetFile.contents}:${rulesFile.contents}`;
        loaded = {
          key,
          markdown: sheetFile.contents,
          rules: parsedRules.rules,
          budget: view.budget,
          sessionHook: view.sessionHook,
          rows: view.rows,
        };
      }
    }
  }

  const fileReadOnly = sheetFile?.readOnly === true;
  const canWrite = canWritePermission && !fileReadOnly;

  const [draftState, setDraftState] = useState<{
    readonly key: string;
    readonly rows: readonly RosterRow[];
  } | null>(null);
  const [savedOverride, setSavedOverride] = useState<{
    readonly baseKey: string;
    readonly markdown: string;
    readonly rows: readonly RosterRow[];
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);

  const activeOverride = loaded && savedOverride?.baseKey === loaded.key ? savedOverride : null;
  const effectiveLoaded =
    loaded && activeOverride
      ? { ...loaded, markdown: activeOverride.markdown, rows: activeOverride.rows }
      : loaded;
  const activeKey = effectiveLoaded ? `${effectiveLoaded.key}:${effectiveLoaded.markdown}` : null;
  const rows =
    effectiveLoaded && draftState?.key === activeKey
      ? draftState.rows
      : (effectiveLoaded?.rows ?? []);
  const setRows = (updater: (current: readonly RosterRow[]) => readonly RosterRow[]) => {
    if (!effectiveLoaded || !activeKey || saving) return;
    setSaveError(null);
    setDraftState((current) => {
      const base = current?.key === activeKey ? current.rows : effectiveLoaded.rows;
      return { key: activeKey, rows: updater(base) };
    });
  };

  const diffs = buildRosterDiff(rows, offer);
  const edited = effectiveLoaded ? applyRosterEdits(effectiveLoaded.markdown, rows, offer) : null;
  const changedRoles = new Set(diffs.map((item) => item.role));
  const problemsByRole = new Map<string, readonly string[]>();
  for (const row of rows) {
    const problems = validateRow(row, row.entries, offer, messages);
    if (problems.length > 0) problemsByRole.set(row.role, problems);
  }
  const hasProblems = problemsByRole.size > 0;
  const canSave = Boolean(
    effectiveLoaded && !saving && diffs.length > 0 && !hasProblems && canWrite,
  );

  const reloadAll = () => {
    setDraftState(null);
    setSavedOverride(null);
    setSaveError(null);
    onReload();
  };

  const updateRowEntries = (
    role: string,
    updater: (entries: readonly RosterEntry[]) => readonly RosterEntry[],
  ) => {
    setRows((current) =>
      current.map((row) => (row.role === role ? { ...row, entries: updater(row.entries) } : row)),
    );
  };

  const handleSave = async () => {
    if (!loaded || !effectiveLoaded || !edited || !canSave) return;
    setSaving(true);
    setSaveError(null);
    const nextMarkdown = edited.markdown;
    const errorMessage = await onWriteSheet(nextMarkdown);
    setSaving(false);
    if (errorMessage !== null) {
      setSaveError(errorMessage);
      return;
    }
    const nextView = buildRosterView(nextMarkdown, loaded.rules, offer);
    setSavedOverride({ baseKey: loaded.key, markdown: nextMarkdown, rows: nextView.rows });
    setDraftState(null);
  };

  const openLandThread = () => {
    const draftId = newDraftId();
    const threadId = newThreadId();
    const projectRef = scopeProjectRef(environmentId, project.id);
    const store = useComposerDraftStore.getState();
    store.setProjectDraftThreadId(projectRef, draftId, {
      threadId,
      createdAt: new Date().toISOString(),
      envMode: "local",
      interactionMode: DEFAULT_INTERACTION_MODE,
    });
    store.setPrompt(draftId, buildLandModelRosterPrompt());
    void navigate({
      to: "/draft/$draftId",
      params: buildDraftThreadRouteParams(draftId),
    });
  };

  const singleRows = rows.filter((row) => !row.panel);
  const panelRows = rows.filter((row) => row.panel);
  const isLoading = loaded === null && loadError === null;

  return (
    <SettingsPageContainer width="wide">
      <div {...searchable("model-roster")} className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border/60 bg-card/40 p-4 shadow-xs/5">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold text-foreground">
                <T>Model roster</T>
              </h1>
              {targets.length > 1 ? (
                <Select
                  value={environmentId}
                  onValueChange={(next) => {
                    if (next) onSelectEnvironment(next as EnvironmentId);
                  }}
                >
                  <SelectTrigger
                    size="compact"
                    className="w-44"
                    aria-label={gt`Agents environment`}
                  >
                    <SelectValue>{target.environmentLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false}>
                    {targets.map((candidate) => (
                      <SelectItem key={candidate.environmentId} value={candidate.environmentId}>
                        {candidate.environmentLabel}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              ) : (
                <Badge variant="outline" size="sm">
                  {target.environmentLabel}
                </Badge>
              )}
              {loaded?.budget ? (
                <Badge variant="secondary" size="sm">
                  {gt`Budget: ${{ budget: loaded.budget }}`}
                </Badge>
              ) : null}
              {loaded?.sessionHook ? (
                <Badge variant="secondary" size="sm">
                  {gt`Session hook: ${{ state: loaded.sessionHook }}`}
                </Badge>
              ) : null}
              {!canWrite ? (
                <Badge variant="warning" size="sm">
                  <T>Read-only</T>
                </Badge>
              ) : null}
            </div>
            <p className="truncate font-mono text-xs text-muted-foreground">
              {`${project.workspaceRoot}/${MODEL_SHEET_RELATIVE_PATH}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={rows.length === 0 || !canWrite || saving}
              onClick={() => setBulkOpen(true)}
            >
              <ArrowLeftRightIcon className="size-3.5" />
              <span>
                <T>Bulk swap</T>
              </span>
            </Button>
            <ModelRosterPresetsPopover
              presets={presets}
              disabled={rows.length === 0 || saving}
              canApply={canWrite && !saving}
              onSave={(name) => savePreset(name, capturePresetRows(rows, offer))}
              onApply={(preset) =>
                setRows((current) => applyPresetToRows(current, preset.rows, offer))
              }
              onDelete={deletePreset}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={diffs.length === 0}
              onClick={() => setDiffOpen(true)}
            >
              <FileDiffIcon className="size-3.5" />
              <span>
                {diffs.length > 0 ? (
                  <T>
                    Diff (<Var>{diffs.length}</Var>)
                  </T>
                ) : (
                  <T>Diff</T>
                )}
              </span>
            </Button>
            <Button
              variant={gitHasUncommittedSheet ? "default" : "outline"}
              size="sm"
              disabled={diffs.length > 0 || saving}
              onClick={openLandThread}
            >
              <GitCommitHorizontalIcon className="size-3.5" />
              <span>
                <T>Commit & push</T>
              </span>
            </Button>
            <Button
              variant="ghost-muted"
              size="icon-sm"
              aria-label={gt`Reload model roster`}
              onClick={reloadAll}
            >
              <RefreshCwIcon className="size-3.5" />
            </Button>
          </div>
        </div>

        {!canWritePermission ? (
          <Alert variant="warning" size="compact">
            <AlertCircleIcon />
            <AlertTitle>
              <T>Write permission required</T>
            </AlertTitle>
            <AlertDescription>
              <T>This connection can view the model roster, but cannot write files to disk.</T>
            </AlertDescription>
          </Alert>
        ) : fileReadOnly ? (
          <Alert variant="warning" size="compact">
            <AlertCircleIcon />
            <AlertTitle>
              <T>File is read-only</T>
            </AlertTitle>
            <AlertDescription>
              <T>models.md resolves outside the workspace root and cannot be written from T3.</T>
            </AlertDescription>
          </Alert>
        ) : null}

        {saveError ? (
          <Alert variant="error" size="compact">
            <AlertCircleIcon />
            <AlertTitle>
              <T>Could not save model roster</T>
            </AlertTitle>
            <AlertDescription>{saveError}</AlertDescription>
          </Alert>
        ) : null}

        {isLoading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner />
          </div>
        ) : loadError ? (
          <Alert variant="error">
            <AlertCircleIcon />
            <AlertTitle>
              <T>Could not load model roster</T>
            </AlertTitle>
            <AlertDescription>{loadError}</AlertDescription>
            <AlertAction>
              <Button size="xs" variant="outline" onClick={reloadAll}>
                <T>Retry</T>
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <div className="space-y-8">
            <SettingsSection
              title={<T>Single-model roles</T>}
              description={
                <T>Each role routes one provider, model, and effort setting for delegated runs.</T>
              }
            >
              {singleRows.map((row) => (
                <RosterRoleRow
                  key={row.role}
                  row={row}
                  offer={offer}
                  changed={changedRoles.has(row.role)}
                  problems={problemsByRole.get(row.role) ?? []}
                  disabled={!canWrite || saving}
                  onUpdateEntry={(entryIndex, next) =>
                    updateRowEntries(row.role, (entries) =>
                      entries.length === 0
                        ? [next]
                        : entries.map((item, idx) => (idx === entryIndex ? next : item)),
                    )
                  }
                  onMoveEntry={() => undefined}
                  onAddSeat={() => undefined}
                  onRemoveSeat={() => undefined}
                />
              ))}
            </SettingsSection>

            <SettingsSection
              title={<T>Multi-model panels</T>}
              description={
                <T>
                  Panels require at least two distinct model families (inherit-parent does not
                  count).
                </T>
              }
            >
              {panelRows.map((row) => (
                <RosterRoleRow
                  key={row.role}
                  row={row}
                  offer={offer}
                  changed={changedRoles.has(row.role)}
                  problems={problemsByRole.get(row.role) ?? []}
                  disabled={!canWrite || saving}
                  onUpdateEntry={(entryIndex, next) =>
                    updateRowEntries(row.role, (entries) =>
                      entries.length === 0
                        ? [next]
                        : entries.map((item, idx) => (idx === entryIndex ? next : item)),
                    )
                  }
                  onMoveEntry={(fromIndex, toIndex) =>
                    updateRowEntries(row.role, (entries) =>
                      moveRosterEntry(entries, fromIndex, toIndex),
                    )
                  }
                  onAddSeat={() => {
                    const fallbackProvider = offer.providers[0];
                    const fallbackModel = fallbackProvider?.models[0];
                    const nextEntry: RosterEntry =
                      fallbackProvider && fallbackModel
                        ? {
                            kind: "target",
                            provider: fallbackProvider.id,
                            model: fallbackModel.id,
                            options: [],
                          }
                        : { kind: "inherit", alias: "inherit-parent" };
                    updateRowEntries(row.role, (entries) => [...entries, nextEntry]);
                  }}
                  onRemoveSeat={(entryIndex) =>
                    updateRowEntries(row.role, (entries) =>
                      entries.filter((_, idx) => idx !== entryIndex),
                    )
                  }
                />
              ))}
            </SettingsSection>

            {diffs.length > 0 ? (
              <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/95 px-4 py-3 shadow-sm backdrop-blur-xs">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-foreground">
                    {gt`${plural(
                      { count: diffs.length },
                      {
                        one: part`${{ count: diffs.length }} role changed`,
                        other: part`${{ count: diffs.length }} roles changed`,
                      },
                    )}`}
                  </span>
                  {hasProblems ? (
                    <Badge variant="error" size="sm">
                      {gt`${plural(
                        { count: problemsByRole.size },
                        {
                          one: part`${{ count: problemsByRole.size }} role has errors`,
                          other: part`${{ count: problemsByRole.size }} roles have errors`,
                        },
                      )}`}
                    </Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => setDraftState(null)}
                  >
                    <RotateCcwIcon className="size-3.5" />
                    <span>
                      <T>Reset</T>
                    </span>
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setDiffOpen(true)}>
                    <FileDiffIcon className="size-3.5" />
                    <span>
                      <T>Preview diff</T>
                    </span>
                  </Button>
                  <Button size="sm" disabled={!canSave} onClick={() => void handleSave()}>
                    <SaveIcon className="size-3.5" />
                    <span>{saving ? <T>Saving…</T> : <T>Save</T>}</span>
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      <ModelRosterBulkSwapDialog
        open={bulkOpen}
        rows={rows}
        offer={offer}
        onApply={(changes) => setRows((current) => applyBulkSwap(current, changes))}
        onOpenChange={setBulkOpen}
      />

      {effectiveLoaded && edited ? (
        <ModelRosterDiffDialog
          open={diffOpen}
          diffs={diffs}
          beforeMarkdown={effectiveLoaded.markdown}
          afterMarkdown={edited.markdown}
          canSave={canSave}
          saving={saving}
          onSave={() => void handleSave()}
          onOpenChange={setDiffOpen}
        />
      ) : null}
    </SettingsPageContainer>
  );
}

function ConnectedModelRosterEditor({
  target,
  targets,
  onSelectEnvironment,
}: {
  readonly target: AgentsProjectTarget;
  readonly targets: readonly AgentsProjectTarget[];
  readonly onSelectEnvironment: (environmentId: EnvironmentId) => void;
}) {
  const messages = useMessages();
  const { environmentId, project } = target;
  const providersByEnvironment = useEnvironmentProviders();
  const providers = providersByEnvironment.get(environmentId) ?? [];
  const canWritePermission = useAtomValue(
    projectEnvironment.writeFile.permissionAtom(environmentId),
  );
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });

  const sheetQuery = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId,
      input: { cwd: project.workspaceRoot, relativePath: MODEL_SHEET_RELATIVE_PATH },
    }),
    messages,
  );
  const rulesQuery = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId,
      input: { cwd: project.workspaceRoot, relativePath: MODEL_RULES_RELATIVE_PATH },
    }),
    messages,
  );
  const diffPreviewQuery = useEnvironmentQuery(
    reviewEnvironment.diffPreview({
      environmentId,
      input: { cwd: project.workspaceRoot, sourceKind: "working-tree", metadataOnly: true },
    }),
    messages,
  );

  const workingFiles =
    diffPreviewQuery.data?.sources.find((entry) => entry.kind === "working-tree")?.files ?? [];
  const gitHasUncommittedSheet = workingFiles.some(
    (file) =>
      file.path === MODEL_SHEET_RELATIVE_PATH ||
      file.path.endsWith(`/${MODEL_SHEET_RELATIVE_PATH}`),
  );

  const handleWriteSheet = async (markdown: string): Promise<string | null> => {
    const result = await writeFile({
      environmentId,
      input: {
        cwd: project.workspaceRoot,
        relativePath: MODEL_SHEET_RELATIVE_PATH,
        contents: markdown,
      },
    });
    if (result._tag === "Failure") {
      return formatEnvironmentQueryError(result.cause, messages);
    }
    sheetQuery.refresh();
    diffPreviewQuery.refresh();
    return null;
  };

  const handleReload = () => {
    sheetQuery.refresh();
    rulesQuery.refresh();
    diffPreviewQuery.refresh();
  };

  return (
    <ModelRosterEditorView
      target={target}
      targets={targets}
      providers={providers}
      sheetFile={sheetQuery.data}
      sheetError={sheetQuery.error}
      rulesFile={rulesQuery.data}
      rulesError={rulesQuery.error}
      canWritePermission={canWritePermission}
      gitHasUncommittedSheet={gitHasUncommittedSheet}
      onSelectEnvironment={onSelectEnvironment}
      onWriteSheet={handleWriteSheet}
      onReload={handleReload}
    />
  );
}

export function ModelRosterSettings() {
  const { environments } = useEnvironments();
  const projects = useProjects();
  const scope = useOptionalSettingsScope();
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(null);

  const connectedEnvironments = environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const targets: AgentsProjectTarget[] = [];
  for (const environment of connectedEnvironments) {
    const project = projects.find(
      (candidate) =>
        candidate.environmentId === environment.environmentId &&
        !candidate.archivedAt &&
        isAgentsProject(candidate),
    );
    if (project) {
      targets.push({
        environmentId: environment.environmentId,
        environmentLabel: environment.label,
        project,
      });
    }
  }

  if (connectedEnvironments.length === 0) {
    return <ModelRosterEmptyView reason="no-environment" />;
  }

  const scopedEnvironmentId = scope?.environment?.environmentId ?? null;
  const activeTarget =
    targets.find((candidate) => candidate.environmentId === selectedEnvironmentId) ??
    targets.find((candidate) => candidate.environmentId === scopedEnvironmentId) ??
    targets[0] ??
    null;

  if (!activeTarget) {
    return <ModelRosterEmptyView reason="no-agents-project" />;
  }

  return (
    <ConnectedModelRosterEditor
      key={`${activeTarget.environmentId}:${activeTarget.project.id}`}
      target={activeTarget}
      targets={targets}
      onSelectEnvironment={setSelectedEnvironmentId}
    />
  );
}
