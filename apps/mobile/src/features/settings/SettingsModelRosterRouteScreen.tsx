import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation } from "@react-navigation/native";
import { isAgentsProject } from "@t3tools/client-runtime/skills/authoring";
import type { EnvironmentId, OrchestrationProjectShell } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Chip } from "../../components/ui/Chip";
import * as Dialog from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { IconButton } from "../../components/ui/IconButton";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { environmentProjects, projectEnvironment } from "../../state/projects";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { reviewEnvironment } from "../../state/review";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  createNewTaskDraft,
  rememberComposerDraftSelection,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";
import { useSettingsEnvironmentFilter } from "./settings-environment-filter";
import {
  applyBulkSwap,
  applyPresetToRows,
  applyRosterEdits,
  buildLandModelRosterPrompt,
  buildRosterDiff,
  buildRosterOffer,
  buildRosterView,
  capturePresetRows,
  MODEL_RULES_RELATIVE_PATH,
  MODEL_SHEET_RELATIVE_PATH,
  modelOf,
  panelFamilies,
  roleNote,
  serialiseEntry,
  splitModelOptions,
  updateEntryOption,
  validateRow,
  type ModelRules,
  type RosterEntry,
  type RosterOffer,
  type RosterPreset,
  type RosterRow,
} from "./model-roster/modelRoster";
import {
  deleteRosterPreset,
  loadRosterPresets,
  saveRosterPreset,
} from "./model-roster/modelRosterPresets";
import {
  ModelRosterBulkSwapSheet,
  ModelRosterDiffSheet,
  ModelRosterPickerSheet,
  ModelRosterPresetsSheet,
} from "./model-roster/ModelRosterSheets";

const EMPTY_CONFIG_ATOM = Atom.make(null);

interface LoadedRoster {
  readonly key: string;
  readonly markdown: string;
  readonly rules: ModelRules;
  readonly budget: string | null;
  readonly sessionHook: string | null;
  readonly rows: readonly RosterRow[];
}

export function SettingsModelRosterRouteScreen() {
  const gt = useGT();
  const environments = useWorkspaceEnvironments();
  const { selectedTargets } = useSettingsEnvironmentFilter();
  const connectedIds = useMemo(
    () =>
      selectedTargets.length > 0
        ? selectedTargets
            .filter((target) =>
              environments.some(
                (env) =>
                  env.environmentId === target.environmentId && env.connectionState === "connected",
              ),
            )
            .map((target) => target.environmentId)
        : environments
            .filter((env) => env.connectionState === "connected")
            .map((env) => env.environmentId),
    [selectedTargets, environments],
  );
  const allProjects = useAtomValue(environmentProjects.projectsAtom);
  const resolvedTarget = useMemo(() => {
    for (const environmentId of connectedIds) {
      const project = allProjects.find(
        (candidate) =>
          candidate.environmentId === environmentId &&
          !candidate.archivedAt &&
          isAgentsProject(candidate),
      );
      if (project) return { environmentId, project };
    }
    return null;
  }, [connectedIds, allProjects]);
  const primaryEnvironmentId = resolvedTarget?.environmentId ?? connectedIds[0] ?? null;
  const agentsProject = resolvedTarget?.project ?? null;
  const envLabel =
    environments.find((env) => env.environmentId === primaryEnvironmentId)?.environmentLabel ??
    null;

  if (!primaryEnvironmentId) {
    return (
      <SettingsScreen title={gt`Model roster`}>
        <View className="flex-1 justify-center p-6">
          <EmptyState
            variant="plain"
            title={gt`No environment connected`}
            detail={gt`Connect an environment with your agents repo to edit the model roster.`}
          />
        </View>
      </SettingsScreen>
    );
  }

  if (!agentsProject) {
    return (
      <SettingsScreen title={gt`Model roster`}>
        <View className="flex-1 justify-center p-6">
          <EmptyState
            variant="plain"
            title={gt`Agents project not found`}
            detail={gt`Add your agents repository as a project to edit t3-pstack’s model roster.`}
          />
        </View>
      </SettingsScreen>
    );
  }

  return (
    <ModelRosterEditor
      environmentId={primaryEnvironmentId}
      environmentLabel={envLabel}
      project={agentsProject}
    />
  );
}

function ModelRosterEditor(props: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string | null;
  readonly project: OrchestrationProjectShell;
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { environmentId, project } = props;
  const config = useAtomValue(
    serverEnvironment.configValueAtom(environmentId) ?? EMPTY_CONFIG_ATOM,
  );
  const offer = useMemo(() => buildRosterOffer(config?.providers ?? []), [config?.providers]);
  const canWrite = useAtomValue(projectEnvironment.writeFile.permissionAtom(environmentId));
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const sheetQuery = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId,
      input: { cwd: project.workspaceRoot, relativePath: MODEL_SHEET_RELATIVE_PATH },
    }),
  );
  const rulesQuery = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId,
      input: { cwd: project.workspaceRoot, relativePath: MODEL_RULES_RELATIVE_PATH },
    }),
  );
  const diffPreview = useEnvironmentQuery(
    reviewEnvironment.diffPreview({
      environmentId,
      input: { cwd: project.workspaceRoot, sourceKind: "working-tree", metadataOnly: true },
    }),
  );

  const parsedSource = useMemo<{
    readonly loaded: LoadedRoster | null;
    readonly parseError: string | null;
  }>(() => {
    if (!sheetQuery.data || !rulesQuery.data) return { loaded: null, parseError: null };
    try {
      const rules = JSON.parse(rulesQuery.data.contents) as ModelRules;
      const view = buildRosterView(sheetQuery.data.contents, rules, offer);
      const key = `${environmentId}:${project.workspaceRoot}:${sheetQuery.data.contents}:${rulesQuery.data.contents}`;
      return {
        loaded: {
          key,
          markdown: sheetQuery.data.contents,
          rules,
          budget: view.budget,
          sessionHook: view.sessionHook,
          rows: view.rows,
        },
        parseError: null,
      };
    } catch (parseError) {
      return {
        loaded: null,
        parseError: parseError instanceof Error ? parseError.message : String(parseError),
      };
    }
  }, [environmentId, project.workspaceRoot, sheetQuery.data, rulesQuery.data, offer]);

  const loaded = parsedSource.loaded;
  const error = sheetQuery.error ?? rulesQuery.error ?? parsedSource.parseError;
  const [draftState, setDraftState] = useState<{
    readonly key: string;
    readonly rows: readonly RosterRow[];
  } | null>(null);
  const rows = loaded && draftState?.key === loaded.key ? draftState.rows : (loaded?.rows ?? []);
  const setRows = (updater: (current: readonly RosterRow[]) => readonly RosterRow[]) => {
    if (!loaded) return;
    setDraftState((current) => {
      const base = current?.key === loaded.key ? current.rows : loaded.rows;
      return { key: loaded.key, rows: updater(base) };
    });
  };
  const [saving, setSaving] = useState(false);
  const [presets, setPresets] = useState<readonly RosterPreset[]>([]);
  const [picker, setPicker] = useState<{
    readonly role: string;
    readonly entryIndex: number;
    readonly entry: RosterEntry;
  } | null>(null);
  const [sheet, setSheet] = useState<"bulk" | "presets" | "diff" | null>(null);

  function reloadAll() {
    setDraftState(null);
    sheetQuery.refresh();
    rulesQuery.refresh();
    diffPreview.refresh();
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Hydrate saved roster presets from local document storage once on mount.
  useEffect(() => {
    let active = true;
    void loadRosterPresets().then((saved) => {
      if (active) setPresets(saved);
    });
    return () => {
      active = false;
    };
  }, []);

  const diffs = useMemo(() => buildRosterDiff(rows, offer), [rows, offer]);
  const problemsByRole = useMemo(() => {
    const map = new Map<string, readonly string[]>();
    for (const row of rows) {
      const problems = validateRow(row, row.entries, offer);
      if (problems.length > 0) map.set(row.role, problems);
    }
    return map;
  }, [rows, offer]);
  const hasProblems = problemsByRole.size > 0;
  const gitHasUncommittedSheet = useMemo(() => {
    const working = diffPreview.data?.sources.find((entry) => entry.kind === "working-tree");
    return (working?.files ?? []).some(
      (file) =>
        file.path === MODEL_SHEET_RELATIVE_PATH ||
        file.path.endsWith(`/${MODEL_SHEET_RELATIVE_PATH}`),
    );
  }, [diffPreview.data]);

  function updateRowEntries(
    role: string,
    updater: (entries: readonly RosterEntry[]) => readonly RosterEntry[],
  ) {
    setRows((current) =>
      current.map((row) => (row.role === role ? { ...row, entries: updater(row.entries) } : row)),
    );
  }

  async function handleSave() {
    if (!loaded || saving || diffs.length === 0 || hasProblems || !canWrite) return;
    const edited = applyRosterEdits(loaded.markdown, rows, offer);
    setSaving(true);
    const result = await writeFile({
      environmentId,
      input: {
        cwd: project.workspaceRoot,
        relativePath: MODEL_SHEET_RELATIVE_PATH,
        contents: edited.markdown,
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      Dialog.alert(
        gt`Could not save model roster`,
        formatEnvironmentQueryError(result.cause, messages),
      );
      return;
    }
    setDraftState(null);
    sheetQuery.refresh();
    diffPreview.refresh();
  }

  function openLandThread() {
    const draftId = createNewTaskDraft({ environmentId, projectId: project.id });
    const prompt = buildLandModelRosterPrompt();
    setComposerDraftText(draftId, prompt);
    rememberComposerDraftSelection(draftId, prompt, { start: prompt.length, end: prompt.length });
    navigation.dispatch(
      StackActions.push("Thread", {
        draft: { draftId, environmentId: String(environmentId), projectId: String(project.id) },
      }),
    );
  }

  const singleRows = rows.filter((row) => !row.panel);
  const panelRows = rows.filter((row) => row.panel);
  const changeCount = diffs.length;
  const changeLabel = gt`${plural(
    { count: changeCount },
    {
      one: part`${{ count: changeCount }} role changed`,
      other: part`${{ count: changeCount }} roles changed`,
    },
  )}`;

  return (
    <SettingsScreen
      title={gt`Model roster`}
      menus={[
        {
          title: gt`More actions`,
          icon: "ellipsis.circle",
          items: [
            {
              id: "bulk-swap",
              title: gt`Bulk model swap`,
              icon: "arrow.left.arrow.right",
              disabled: rows.length === 0,
              onPress: () => setSheet("bulk"),
            },
            {
              id: "presets",
              title: gt`Saved rosters`,
              icon: "square.on.square",
              disabled: rows.length === 0,
              onPress: () => setSheet("presets"),
            },
            {
              id: "land",
              title: gt`Land in T3`,
              icon: "arrow.up.circle",
              onPress: openLandThread,
            },
            {
              id: "reload",
              title: gt`Reload`,
              icon: "arrow.clockwise",
              onPress: reloadAll,
            },
          ],
        },
      ]}
    >
      <View className="flex-1">
        {loaded === null && error === null ? (
          <View className="flex-1 items-center justify-center p-6">
            <AppActivityIndicator />
          </View>
        ) : error ? (
          <View className="flex-1 items-center justify-center gap-3 p-6">
            <Text className="text-center text-danger-foreground">{error}</Text>
            <Button size="compact" label={gt`Retry`} onPress={reloadAll} />
          </View>
        ) : (
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-4 px-5 pt-4"
            contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}
          >
            <View className="gap-2 rounded-2xl bg-grouped-card p-4">
              <View className="flex-row flex-wrap items-center gap-2">
                {loaded?.budget ? (
                  <Text className="rounded-md border border-border-subtle px-2 py-0.5 text-xs text-foreground-muted">
                    {gt`Budget: ${{ budget: loaded.budget }}`}
                  </Text>
                ) : null}
                {loaded?.sessionHook ? (
                  <Text className="rounded-md border border-border-subtle px-2 py-0.5 text-xs text-foreground-muted">
                    {gt`Session hook: ${{ state: loaded.sessionHook }}`}
                  </Text>
                ) : null}
                {props.environmentLabel ? (
                  <Text className="text-xs text-foreground-muted">{props.environmentLabel}</Text>
                ) : null}
              </View>
              <Text className="font-mono text-xs text-foreground-muted" numberOfLines={1}>
                {MODEL_SHEET_RELATIVE_PATH}
              </Text>
              <View className="flex-row flex-wrap gap-2 pt-1">
                <Chip label={gt`Bulk swap`} onPress={() => setSheet("bulk")} />
                <Chip
                  label={
                    presets.length > 0
                      ? gt`Saved rosters (${{ count: presets.length }})`
                      : gt`Saved rosters`
                  }
                  onPress={() => setSheet("presets")}
                />
                {gitHasUncommittedSheet ? (
                  <Chip label={gt`Land in T3`} selected onPress={openLandThread} />
                ) : null}
              </View>
            </View>

            <SettingsSection title={gt`Single-model roles`}>
              {singleRows.map((row) => (
                <RosterRoleCard
                  key={row.role}
                  row={row}
                  offer={offer}
                  problems={problemsByRole.get(row.role) ?? []}
                  onPickEntry={(entryIndex, entry) =>
                    setPicker({ role: row.role, entryIndex, entry })
                  }
                  onUpdateEntry={(entryIndex, next) =>
                    updateRowEntries(row.role, (entries) =>
                      entries.map((item, idx) => (idx === entryIndex ? next : item)),
                    )
                  }
                  onAddSeat={() => undefined}
                  onRemoveSeat={() => undefined}
                />
              ))}
            </SettingsSection>

            <SettingsSection title={gt`Multi-model panels`}>
              {panelRows.map((row) => (
                <RosterRoleCard
                  key={row.role}
                  row={row}
                  offer={offer}
                  problems={problemsByRole.get(row.role) ?? []}
                  onPickEntry={(entryIndex, entry) =>
                    setPicker({ role: row.role, entryIndex, entry })
                  }
                  onUpdateEntry={(entryIndex, next) =>
                    updateRowEntries(row.role, (entries) =>
                      entries.map((item, idx) => (idx === entryIndex ? next : item)),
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
                    setPicker({
                      role: row.role,
                      entryIndex: row.entries.length,
                      entry: nextEntry,
                    });
                  }}
                  onRemoveSeat={(entryIndex) =>
                    updateRowEntries(row.role, (entries) =>
                      entries.filter((_, idx) => idx !== entryIndex),
                    )
                  }
                />
              ))}
            </SettingsSection>
          </ScrollView>
        )}

        {diffs.length > 0 ? (
          <View
            className="flex-row flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-screen px-4 pt-2.5"
            style={{ paddingBottom: Math.max(10, insets.bottom) }}
          >
            <View className="flex-row items-center gap-2">
              <Chip label={changeLabel} onPress={() => setSheet("diff")} />
              <Chip label={gt`Reset`} onPress={() => setDraftState(null)} />
            </View>
            <Button
              size="compact"
              tone="primary"
              label={gt`Save`}
              loading={saving}
              disabled={saving || hasProblems || !canWrite}
              onPress={() => void handleSave()}
            />
          </View>
        ) : null}
      </View>

      {picker ? (
        <ModelRosterPickerSheet
          title={picker.role}
          entry={picker.entry}
          offer={offer}
          onSelect={(next) =>
            updateRowEntries(picker.role, (entries) =>
              entries.map((item, idx) => (idx === picker.entryIndex ? next : item)),
            )
          }
          onClose={() => setPicker(null)}
        />
      ) : null}

      {sheet === "bulk" ? (
        <ModelRosterBulkSwapSheet
          rows={rows}
          offer={offer}
          onApply={(changes) => setRows((current) => applyBulkSwap(current, changes))}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet === "presets" ? (
        <ModelRosterPresetsSheet
          presets={presets}
          onSave={async (name) => {
            const next = await saveRosterPreset(presets, name, capturePresetRows(rows, offer));
            setPresets(next);
          }}
          onApply={(preset) => setRows((current) => applyPresetToRows(current, preset.rows, offer))}
          onDelete={async (name) => {
            const next = await deleteRosterPreset(presets, name);
            setPresets(next);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet === "diff" ? (
        <ModelRosterDiffSheet diffs={diffs} onClose={() => setSheet(null)} />
      ) : null}
    </SettingsScreen>
  );
}

function RosterRoleCard(props: {
  readonly row: RosterRow;
  readonly offer: RosterOffer;
  readonly problems: readonly string[];
  readonly onPickEntry: (index: number, entry: RosterEntry) => void;
  readonly onUpdateEntry: (index: number, next: RosterEntry) => void;
  readonly onAddSeat: () => void;
  readonly onRemoveSeat: (index: number) => void;
}) {
  const gt = useGT();
  const { row, offer, problems } = props;
  const families = row.panel ? panelFamilies(row.entries, offer) : [];
  const note = roleNote(row);

  return (
    <View className="gap-2.5 border-b border-border-subtle px-4 py-3.5 last:border-b-0">
      <View className="flex-row items-start justify-between gap-2">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-t3-medium text-foreground">{row.role}</Text>
          {note ? <Text className="text-xs text-foreground-muted">{note}</Text> : null}
        </View>
        {row.panel ? (
          <Text className="rounded-md border border-border-subtle px-1.5 py-0.5 text-xs text-foreground-muted">
            {gt`${plural(
              { count: families.length },
              {
                one: part`${{ count: families.length }} family`,
                other: part`${{ count: families.length }} families`,
              },
            )}`}
          </Text>
        ) : null}
      </View>

      {(() => {
        const seenKeys = new Map<string, number>();
        return row.entries.map((entry, index) => {
          const serialised = serialiseEntry(entry, offer) || "empty";
          const occurrence = (seenKeys.get(serialised) ?? 0) + 1;
          seenKeys.set(serialised, occurrence);
          const seatKey = `${row.role}:${serialised}#${occurrence}`;
          const model =
            entry.kind === "target" ? modelOf(offer, entry.provider, entry.model) : null;
          const primary =
            entry.kind === "target" ? splitModelOptions(model, entry.options).primary : null;
          return (
            <View key={seatKey} className="gap-1.5 rounded-xl bg-subtle p-2.5">
              <View className="flex-row items-center gap-1">
                <Pressable
                  accessibilityRole="button"
                  className="min-h-9 min-w-0 flex-1 justify-center active:opacity-70"
                  onPress={() => props.onPickEntry(index, entry)}
                >
                  <Text className="font-mono text-sm text-foreground" numberOfLines={1}>
                    {entry.kind === "target"
                      ? `${entry.provider}/${entry.model}`
                      : serialiseEntry(entry, offer)}
                  </Text>
                </Pressable>
                {row.panel && row.entries.length > 1 ? (
                  <IconButton
                    icon="xmark"
                    accessibilityLabel={gt`Remove seat`}
                    onPress={() => props.onRemoveSeat(index)}
                  />
                ) : null}
              </View>
              {entry.kind === "target" && primary ? (
                <View className="flex-row flex-wrap gap-1.5">
                  {primary.values.map((choice) => (
                    <Chip
                      key={choice.id}
                      label={choice.label}
                      selected={primary.value === choice.id}
                      onPress={() =>
                        props.onUpdateEntry(
                          index,
                          updateEntryOption(
                            entry,
                            primary.id,
                            primary.value === choice.id ? "" : choice.id,
                          ),
                        )
                      }
                    />
                  ))}
                </View>
              ) : null}
            </View>
          );
        });
      })()}

      {row.panel ? (
        <View className="self-start">
          <Chip icon="plus" label={gt`Add seat`} onPress={props.onAddSeat} />
        </View>
      ) : null}

      {problems.map((problem) => (
        <Text key={problem} className="text-xs text-danger-foreground">
          {problem}
        </Text>
      ))}
    </View>
  );
}
