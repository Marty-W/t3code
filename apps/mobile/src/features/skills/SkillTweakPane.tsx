import { formatSkillBytes } from "@t3tools/client-runtime/skills/list-state";
import {
  buildSkillTextDiff,
  computeSkillTriggerDelta,
  parseSkillMarkdownSections,
  SKILL_OVERVIEW_HEADING,
  skillFulltextNoteId,
  type SkillMarkdownSection,
  type SkillReviewQueueState,
  type SkillTriggerDraft,
} from "@t3tools/client-runtime/skills/tweak";
import {
  removeSkillReviewNote,
  setSkillTriggerDraft,
  upsertSkillReviewNote,
} from "@t3tools/client-runtime/skills/tweak-store";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { appAtomRegistry } from "../../state/atom-registry";

export function SkillTweakPane(props: {
  readonly queueKey: string;
  readonly queue: SkillReviewQueueState;
  readonly enabled: boolean;
  readonly originalDescription: string;
  readonly originalInvoke: SkillTriggerDraft["invoke"];
  readonly currentTotalAutoBytes: number;
  readonly activeFilePath: string;
  readonly activeBody: string;
  readonly truncated?: boolean;
  readonly onOpenFullText?: () => void;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { queueKey, queue, originalDescription, originalInvoke, activeFilePath, truncated } = props;
  const draft = queue.triggerDraft ?? { description: originalDescription, invoke: originalInvoke };
  const delta = computeSkillTriggerDelta({ ...props, draft });
  const signedDelta = `${delta.byteDelta > 0 ? "+" : ""}${delta.byteDelta} B`;
  const sections = parseSkillMarkdownSections(props.activeBody);
  const fulltextNote = queue.notes.find(
    (item) => item.id === skillFulltextNoteId(activeFilePath) && item.source === "fulltext-edit",
  );

  function updateTrigger(next: SkillTriggerDraft) {
    const unchanged = next.description === originalDescription && next.invoke === originalInvoke;
    setSkillTriggerDraft(appAtomRegistry, queueKey, unchanged ? null : next);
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
            <Chip
              label={gt`Reset`}
              onPress={() => setSkillTriggerDraft(appAtomRegistry, queueKey, null)}
            />
          ) : null}
        </View>
        <TextInput
          accessibilityLabel={gt`Skill description`}
          placeholder={gt`Skill description`}
          multiline
          scrollEnabled={false}
          textAlignVertical="top"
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
      {fulltextNote ? (
        <View className="gap-2 rounded-2xl bg-grouped-card p-4">
          <Text className="text-sm text-foreground-muted">
            {gt`This file has full-text edits queued.`}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {props.onOpenFullText ? (
              <Chip label={gt`Open Full text`} onPress={props.onOpenFullText} />
            ) : null}
            <Chip
              label={gt`Reset`}
              onPress={() => removeSkillReviewNote(appAtomRegistry, queueKey, fulltextNote.id)}
            />
          </View>
        </View>
      ) : null}
      {sections.map((section) => {
        const id = `section:${activeFilePath}:${section.id}`;
        const existing = queue.notes.find((item) => item.id === id);
        return (
          <SectionCard
            key={id}
            section={section}
            editedText={existing?.editedText}
            defaultExpanded={sections.length === 1 || existing !== undefined}
            editable={!truncated && !fulltextNote}
            onChange={(nextText) => {
              const diff = buildSkillTextDiff(activeFilePath, section.body, nextText);
              if (!diff) {
                removeSkillReviewNote(appAtomRegistry, queueKey, id);
                return;
              }
              upsertSkillReviewNote(appAtomRegistry, queueKey, {
                id,
                source: "section-tweak",
                file: activeFilePath,
                heading: section.heading,
                lineNumber: section.lineNumber,
                editedText: nextText,
                note: diff,
              });
            }}
            onReset={() => removeSkillReviewNote(appAtomRegistry, queueKey, id)}
          />
        );
      })}
    </NativeScrollView>
  );
}

function SectionCard(props: {
  readonly section: SkillMarkdownSection;
  readonly editedText: string | undefined;
  readonly defaultExpanded: boolean;
  readonly editable: boolean;
  readonly onChange: (text: string) => void;
  readonly onReset: () => void;
}) {
  const gt = useGT();
  const { section, editedText, editable } = props;
  const [expanded, setExpanded] = useState(props.defaultExpanded);
  const changed = editedText !== undefined;
  const value = editedText ?? section.body;
  const heading =
    section.id === "overview" && section.heading === SKILL_OVERVIEW_HEADING
      ? gt`Overview`
      : section.heading;

  return (
    <View className="gap-2 rounded-2xl bg-grouped-card px-4 pb-4 pt-2">
      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          className="min-h-11 flex-1 flex-row items-center gap-2 active:opacity-70"
          onPress={() => setExpanded(!expanded)}
        >
          <SymbolView
            name={expanded ? "chevron.down" : "chevron.right"}
            size={14}
            tintColorClassName="accent-icon-muted"
          />
          <Text className="flex-1 text-base font-t3-medium text-foreground">{heading}</Text>
        </Pressable>
        {changed ? <Chip label={gt`Reset`} onPress={props.onReset} /> : null}
      </View>
      {expanded ? (
        <TextInput
          multiline
          scrollEnabled={false}
          editable={editable}
          textAlignVertical="top"
          value={value}
          onChangeText={props.onChange}
          accessibilityLabel={heading}
          placeholder={gt`Section text`}
          className="min-h-24 rounded-xl bg-subtle px-3 py-2 font-mono text-sm leading-5 text-foreground placeholder:text-foreground-muted"
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          className="active:opacity-70"
          onPress={() => setExpanded(true)}
        >
          <Text className="text-sm leading-5 text-foreground-muted" numberOfLines={3}>
            {value}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
