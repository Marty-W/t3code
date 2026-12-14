import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Chip } from "../../components/ui/Chip";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { formatSkillBytes } from "./skillsListState";
import {
  computeSkillTriggerDelta,
  parseSkillMarkdownSections,
  SKILL_OVERVIEW_HEADING,
  type SkillMarkdownSection,
  type SkillReviewQueueState,
  type SkillTriggerDraft,
} from "./skillTweak";
import { setSkillTriggerDraft, upsertSkillReviewNote } from "./skillTweakStore";

export function SkillTweakPane(props: {
  readonly queueKey: string;
  readonly queue: SkillReviewQueueState;
  readonly enabled: boolean;
  readonly originalDescription: string;
  readonly originalInvoke: SkillTriggerDraft["invoke"];
  readonly currentTotalAutoBytes: number;
  readonly activeFilePath: string;
  readonly activeBody: string;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { queueKey, queue, originalDescription, originalInvoke, activeFilePath } = props;
  const draft = queue.triggerDraft ?? { description: originalDescription, invoke: originalInvoke };
  const delta = computeSkillTriggerDelta({ ...props, draft });
  const signedDelta = `${delta.byteDelta > 0 ? "+" : ""}${delta.byteDelta} B`;
  const sections = parseSkillMarkdownSections(props.activeBody);

  function updateTrigger(next: SkillTriggerDraft) {
    const unchanged = next.description === originalDescription && next.invoke === originalInvoke;
    setSkillTriggerDraft(queueKey, unchanged ? null : next);
  }

  return (
    <NativeScrollView
      className="flex-1"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 16 + insets.bottom }}
    >
      <View className="gap-3 rounded-2xl bg-grouped-card p-4">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="shrink text-base font-t3-medium text-foreground">{gt`Trigger & budget`}</Text>
          {delta.changed ? (
            <Chip label={gt`Reset`} onPress={() => setSkillTriggerDraft(queueKey, null)} />
          ) : null}
        </View>
        <TextInput
          accessibilityLabel={gt`Skill description`}
          placeholder={gt`Skill description`}
          multiline
          value={draft.description}
          onChangeText={(description) => updateTrigger({ ...draft, description })}
          className="min-h-20 rounded-xl bg-subtle px-3 py-2 text-base text-foreground placeholder:text-foreground-muted"
        />
        <SegmentedControl<SkillTriggerDraft["invoke"]>
          variant="card"
          options={[
            { value: "auto", label: gt`Auto` },
            { value: "typed", label: gt`Typed` },
          ]}
          selected={draft.invoke}
          onSelect={(invoke) => updateTrigger({ ...draft, invoke })}
        />
        <Text textRole="footnote" className="text-foreground-muted">
          {gt`Auto: ${{ bytes: formatSkillBytes(delta.draftAutoBytes) }} (${{ delta: signedDelta }}) · Projected total: ${{ total: formatSkillBytes(delta.projectedTotalAutoBytes) }}`}
        </Text>
      </View>
      {sections.map((section) => {
        const id = `section:${activeFilePath}:${section.id}`;
        const note = queue.notes.find((item) => item.id === id)?.note;
        return (
          <SectionCard
            key={id}
            section={section}
            note={note}
            onSave={(text) =>
              upsertSkillReviewNote(queueKey, {
                id,
                source: "section-tweak",
                file: activeFilePath,
                heading: section.heading,
                lineNumber: section.lineNumber,
                note: text,
              })
            }
          />
        );
      })}
    </NativeScrollView>
  );
}

function SectionCard(props: {
  readonly section: SkillMarkdownSection;
  readonly note: string | undefined;
  readonly onSave: (note: string) => void;
}) {
  const gt = useGT();
  const { section, note } = props;
  const [expanded, setExpanded] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const heading =
    section.id === "overview" && section.heading === SKILL_OVERVIEW_HEADING
      ? gt`Overview`
      : section.heading;

  function save(text: string) {
    props.onSave(text);
    setEdit(null);
  }

  return (
    <View className="gap-2 rounded-2xl bg-grouped-card px-4 pb-4 pt-2">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        className="min-h-11 flex-row items-center gap-2 active:opacity-70"
        onPress={() => setExpanded(!expanded)}
      >
        <SymbolView
          name={expanded ? "chevron.down" : "chevron.right"}
          size={14}
          tintColorClassName="accent-icon-muted"
        />
        <Text className="flex-1 text-base font-t3-medium text-foreground">{heading}</Text>
      </Pressable>
      {expanded && section.body ? (
        <Text className="text-sm leading-5 text-foreground-muted">{section.body}</Text>
      ) : null}
      {edit === null ? (
        <>
          {note ? <Text className="text-foreground">{note}</Text> : null}
          <View className="self-start">
            <Chip
              label={note ? gt`Edit tweak` : gt`Tweak section`}
              icon={note ? "square.and.pencil" : "plus"}
              onPress={() => setEdit(note ?? "")}
            />
          </View>
        </>
      ) : (
        <>
          <TextInput
            autoFocus
            multiline
            value={edit}
            onChangeText={setEdit}
            accessibilityLabel={gt`Tweak section`}
            placeholder={gt`What should change here?`}
            className="min-h-16 rounded-xl bg-subtle px-3 py-2 text-base text-foreground placeholder:text-foreground-muted"
          />
          <View className="flex-row flex-wrap items-center gap-2">
            <Button
              size="compact"
              tone="primary"
              label={gt`Save`}
              disabled={!edit.trim()}
              onPress={() => save(edit)}
            />
            <Chip label={gt`Cancel`} onPress={() => setEdit(null)} />
            {note ? <Chip icon="trash" label={gt`Remove`} onPress={() => save("")} /> : null}
          </View>
        </>
      )}
    </View>
  );
}
