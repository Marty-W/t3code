import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Chip } from "../../../components/ui/Chip";
import { IconButton } from "../../../components/ui/IconButton";
import { Sheet } from "../../../components/ui/Sheet";
import { useSheetContentBottomInset } from "../../../components/ui/useBarInset";
import { cn } from "../../../lib/cn";
import {
  activeSheetModels,
  applyTargetSelection,
  INHERIT_ALIASES,
  modelOf,
  previewBulkSwap,
  splitModelOptions,
  updateEntryOption,
  validatePresetName,
  type BulkSwapChange,
  type BulkSwapEffortMode,
  type InheritAlias,
  type RosterDiffItem,
  type RosterEntry,
  type RosterOffer,
  type RosterPreset,
  type RosterRow,
} from "@t3tools/client-runtime/model-roster";

export function ModelRosterPickerSheet(props: {
  readonly title: string;
  readonly entry: RosterEntry;
  readonly offer: RosterOffer;
  readonly onSelect: (next: RosterEntry) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const bottom = useSheetContentBottomInset();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<RosterEntry>(props.entry);
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (haystack: string) =>
    tokens.every((token) => haystack.toLowerCase().includes(token));

  const activeModel =
    draft.kind === "target" ? modelOf(props.offer, draft.provider, draft.model) : null;
  const split =
    draft.kind === "target"
      ? splitModelOptions(activeModel, draft.options, messages)
      : { primary: null, secondary: [] };
  const inheritAliases = INHERIT_ALIASES.filter((alias) => matches(alias));

  return (
    <Sheet title={props.title} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: bottom, gap: 14 }}
      >
        <TextInput
          accessibilityLabel={gt`Search models`}
          placeholder={gt`Search providers or models`}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          className="min-h-11 rounded-xl bg-grouped-card px-3 text-base text-foreground placeholder:text-foreground-muted"
        />

        {draft.kind === "target" && (split.primary || split.secondary.length > 0) ? (
          <View className="gap-3 rounded-2xl bg-grouped-card p-4">
            <Text className="font-mono text-xs text-foreground-muted">
              {`${draft.provider}/${draft.model}`}
            </Text>
            {split.primary ? (
              <View className="gap-1.5">
                <Text className="text-sm font-t3-medium text-foreground">
                  {split.primary.label}
                </Text>
                <View className="flex-row flex-wrap gap-1.5">
                  <Chip
                    label={gt`Default`}
                    selected={split.primary.value === ""}
                    onPress={() => setDraft(updateEntryOption(draft, split.primary!.id, ""))}
                  />
                  {split.primary.values.map((choice) => (
                    <Chip
                      key={choice.id}
                      label={choice.label}
                      selected={split.primary!.value === choice.id}
                      onPress={() =>
                        setDraft(updateEntryOption(draft, split.primary!.id, choice.id))
                      }
                    />
                  ))}
                </View>
              </View>
            ) : null}
            {split.secondary.map((option) => (
              <View key={option.id} className="gap-1.5">
                <Text className="text-sm font-t3-medium text-foreground">{option.label}</Text>
                <View className="flex-row flex-wrap gap-1.5">
                  <Chip
                    label={gt`Default`}
                    selected={option.value === ""}
                    onPress={() => setDraft(updateEntryOption(draft, option.id, ""))}
                  />
                  {option.values.map((choice) => (
                    <Chip
                      key={choice.id}
                      label={choice.label}
                      selected={option.value === choice.id}
                      onPress={() => setDraft(updateEntryOption(draft, option.id, choice.id))}
                    />
                  ))}
                </View>
              </View>
            ))}
            <Button
              fullWidth
              size="compact"
              tone="primary"
              label={gt`Apply selection`}
              onPress={() => {
                props.onSelect(draft);
                props.onClose();
              }}
            />
          </View>
        ) : null}

        {inheritAliases.length > 0 ? (
          <View className="gap-2">
            <Text className="px-1 text-xs font-t3-medium uppercase text-foreground-muted">
              {gt`Inherit`}
            </Text>
            <View className="overflow-hidden rounded-2xl bg-grouped-card">
              {inheritAliases.map((alias) => {
                const selected = draft.kind === "inherit" && draft.alias === alias;
                return (
                  <Pressable
                    key={alias}
                    accessibilityRole="button"
                    onPress={() => {
                      props.onSelect({ kind: "inherit", alias });
                      props.onClose();
                    }}
                    className={cn(
                      "min-h-11 flex-row items-center justify-between px-4 py-2.5 active:bg-row-hover",
                      selected && "bg-thread-selected",
                    )}
                  >
                    <Text className="font-mono text-sm text-foreground">{alias}</Text>
                    <Text className="text-xs text-foreground-muted">{gt`Parent model`}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {props.offer.providers.map((provider) => {
          const models = provider.models.filter((model) =>
            matches(`${provider.id} ${provider.label} ${model.id} ${model.label}`),
          );
          if (models.length === 0) return null;
          return (
            <View key={provider.id} className="gap-2">
              <Text className="px-1 text-xs font-t3-medium uppercase text-foreground-muted">
                {provider.label}
              </Text>
              <View className="overflow-hidden rounded-2xl bg-grouped-card">
                {models.map((model) => {
                  const selected =
                    draft.kind === "target" &&
                    draft.provider === provider.id &&
                    draft.model === model.id;
                  return (
                    <Pressable
                      key={`${provider.id}/${model.id}`}
                      accessibilityRole="button"
                      onPress={() =>
                        setDraft(applyTargetSelection(draft, provider.id, model.id, props.offer))
                      }
                      className={cn(
                        "min-h-11 flex-row items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5 last:border-b-0 active:bg-row-hover",
                        selected && "bg-thread-selected",
                      )}
                    >
                      <View className="min-w-0 flex-1">
                        <Text className="text-base text-foreground" numberOfLines={1}>
                          {model.label}
                        </Text>
                        <Text className="font-mono text-xs text-foreground-muted" numberOfLines={1}>
                          {`${provider.id}/${model.id}`}
                        </Text>
                      </View>
                      {selected ? (
                        <Text className="text-xs font-t3-medium text-foreground-muted">
                          {gt`Selected`}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

export function ModelRosterBulkSwapSheet(props: {
  readonly rows: readonly RosterRow[];
  readonly offer: RosterOffer;
  readonly onApply: (changes: readonly BulkSwapChange[]) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const bottom = useSheetContentBottomInset();
  const activeModels = activeSheetModels(props.rows);
  const [sourceKey, setSourceKey] = useState<string>(activeModels[0]?.key ?? "");
  const [target, setTarget] = useState<
    | { readonly kind: "inherit"; readonly alias: InheritAlias }
    | { readonly kind: "target"; readonly provider: string; readonly model: string }
    | null
  >(null);
  const [effortMode, setEffortMode] = useState<BulkSwapEffortMode>({ kind: "auto" });
  const targetModel =
    target?.kind === "target" ? modelOf(props.offer, target.provider, target.model) : null;
  const primaryOption = splitModelOptions(targetModel, [], messages).primary;
  const changes = target
    ? previewBulkSwap(props.rows, sourceKey, target, effortMode, props.offer)
    : [];

  return (
    <Sheet title={gt`Bulk model swap`} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 16, paddingBottom: bottom, gap: 16 }}
      >
        <View className="gap-2">
          <Text className="text-sm font-t3-medium text-foreground">{gt`Replace`}</Text>
          <View className="flex-row flex-wrap gap-1.5">
            {activeModels.map((item) => (
              <Chip
                key={item.key}
                label={`${item.key} (${item.roleCount})`}
                selected={sourceKey === item.key}
                onPress={() => setSourceKey(item.key)}
              />
            ))}
          </View>
        </View>

        <View className="gap-2">
          <Text className="text-sm font-t3-medium text-foreground">{gt`With`}</Text>
          <View className="flex-row flex-wrap gap-1.5">
            {INHERIT_ALIASES.map((alias) => (
              <Chip
                key={alias}
                label={alias}
                selected={target?.kind === "inherit" && target.alias === alias}
                onPress={() => {
                  setTarget({ kind: "inherit", alias });
                  setEffortMode({ kind: "auto" });
                }}
              />
            ))}
            {props.offer.providers.flatMap((provider) =>
              provider.models.map((model) => {
                const key = `${provider.id}/${model.id}`;
                const selected =
                  target?.kind === "target" &&
                  target.provider === provider.id &&
                  target.model === model.id;
                return (
                  <Chip
                    key={key}
                    label={key}
                    selected={selected}
                    onPress={() => {
                      setTarget({ kind: "target", provider: provider.id, model: model.id });
                      setEffortMode({ kind: "auto" });
                    }}
                  />
                );
              }),
            )}
          </View>
        </View>

        {primaryOption ? (
          <View className="gap-2">
            <Text className="text-sm font-t3-medium text-foreground">{primaryOption.label}</Text>
            <View className="flex-row flex-wrap gap-1.5">
              <Chip
                label={gt`Keep current`}
                selected={effortMode.kind === "auto"}
                onPress={() => setEffortMode({ kind: "auto" })}
              />
              {primaryOption.values.map((choice) => (
                <Chip
                  key={choice.id}
                  label={choice.label}
                  selected={effortMode.kind === "explicit" && effortMode.value === choice.id}
                  onPress={() => setEffortMode({ kind: "explicit", value: choice.id })}
                />
              ))}
            </View>
          </View>
        ) : null}

        {changes.length > 0 ? (
          <View className="gap-2 rounded-2xl bg-grouped-card p-3">
            <Text className="text-xs font-t3-medium uppercase text-foreground-muted">
              {gt`Preview`}
            </Text>
            {changes.map((change) => (
              <View key={`${change.role}:${change.entryIndex}`} className="gap-0.5">
                <Text className="text-sm font-t3-medium text-foreground">{change.role}</Text>
                <Text className="font-mono text-xs text-danger-foreground">{`- ${change.before}`}</Text>
                <Text className="font-mono text-xs text-adaptive-emerald-600-400">
                  {`+ ${change.after}`}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Button
          fullWidth
          tone="primary"
          label={gt`Apply swap`}
          disabled={changes.length === 0}
          onPress={() => {
            props.onApply(changes);
            props.onClose();
          }}
        />
      </ScrollView>
    </Sheet>
  );
}

export function ModelRosterPresetsSheet(props: {
  readonly presets: readonly RosterPreset[];
  readonly onSave: (name: string) => Promise<void>;
  readonly onApply: (preset: RosterPreset) => void;
  readonly onDelete: (name: string) => Promise<void>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const bottom = useSheetContentBottomInset();
  const [name, setName] = useState("");
  const validName = validatePresetName(name);

  return (
    <Sheet title={gt`Saved rosters`} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: bottom, gap: 14 }}
      >
        <View className="flex-row items-center gap-2">
          <TextInput
            accessibilityLabel={gt`Roster name`}
            placeholder={gt`Save current roster as…`}
            value={name}
            onChangeText={setName}
            className="min-h-11 flex-1 rounded-xl bg-grouped-card px-3 text-base text-foreground placeholder:text-foreground-muted"
          />
          <Button
            size="compact"
            tone="primary"
            label={gt`Save`}
            disabled={validName === null}
            onPress={() => {
              if (!validName) return;
              void props.onSave(validName).then(() => setName(""));
            }}
          />
        </View>

        {props.presets.length === 0 ? (
          <Text className="py-4 text-center text-sm text-foreground-muted">
            {gt`No saved rosters yet.`}
          </Text>
        ) : (
          <View className="gap-2">
            {props.presets.map((preset) => (
              <View
                key={preset.name}
                className="flex-row items-center gap-2 rounded-2xl bg-grouped-card py-2.5 pl-4 pr-1"
              >
                <Pressable
                  accessibilityRole="button"
                  className="min-w-0 flex-1 gap-0.5 active:opacity-70"
                  onPress={() => {
                    props.onApply(preset);
                    props.onClose();
                  }}
                >
                  <Text className="text-base font-t3-medium text-foreground" numberOfLines={1}>
                    {preset.name}
                  </Text>
                  <Text className="text-xs text-foreground-muted">
                    {gt`Tap to load into draft`}
                  </Text>
                </Pressable>
                <IconButton
                  icon="trash"
                  accessibilityLabel={gt`Remove`}
                  onPress={() => void props.onDelete(preset.name)}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </Sheet>
  );
}

export function ModelRosterDiffSheet(props: {
  readonly diffs: readonly RosterDiffItem[];
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const bottom = useSheetContentBottomInset();
  return (
    <Sheet title={gt`Pending changes`} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 16, paddingBottom: bottom, gap: 12 }}
      >
        {props.diffs.map((item) => (
          <View key={item.role} className="gap-1 rounded-2xl bg-grouped-card p-3">
            <Text className="text-sm font-t3-medium text-foreground">{item.role}</Text>
            {item.before ? (
              <Text className="font-mono text-xs text-danger-foreground">{`- ${item.before}`}</Text>
            ) : null}
            <Text className="font-mono text-xs text-adaptive-emerald-600-400">
              {`+ ${item.after}`}
            </Text>
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}
