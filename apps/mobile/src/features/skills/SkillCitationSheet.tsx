import {
  buildSkillCopyQuote,
  buildSkillThreadQuote,
  type SkillCitationDraft,
} from "@t3tools/client-runtime/skills/citation";
import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { Sheet } from "../../components/ui/Sheet";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";

export function SkillCitationSheet(props: {
  readonly skill: SkillCatalogItem;
  readonly citation: SkillCitationDraft;
  readonly sourceThread: { readonly id: string; readonly title: string } | null;
  readonly canQuoteInNewThread: boolean;
  readonly onClose: () => void;
  readonly onQueueAnnotation?: (note: string) => void;
  readonly onQuoteInThread: (threadId: string, markdown: string) => void;
  readonly onQuoteInNewThread: (markdown: string) => void;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const [note, setNote] = useState("");
  const { citation, skill, sourceThread } = props;
  const threadQuote = (includeForkHint: boolean) =>
    buildSkillThreadQuote({
      skill,
      text: citation.text,
      filePath: citation.filePath,
      note,
      includeForkHint,
    });

  return (
    <Sheet title={gt({ context: "noun, a quoted passage" })`Cite`} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          gap: 14,
          paddingBottom: Math.max(20, insets.bottom),
        }}
      >
        <View className="gap-1.5 rounded-2xl bg-grouped-card px-3.5 py-3">
          <Text textRole="caption" className="text-foreground-muted" numberOfLines={1}>
            {gt`${{ name: skill.name }} · ${{ file: citation.fileLabel }}`}
          </Text>
          <View className="flex-row gap-2.5">
            <View className="w-1 rounded-full bg-primary" />
            <Text
              textRole="footnote"
              numberOfLines={3}
              ellipsizeMode="tail"
              className="min-w-0 flex-1 text-foreground"
            >
              {citation.text}
            </Text>
          </View>
        </View>

        <ListSection title={gt({ context: "noun, optional annotation on a quote" })`Note`}>
          <TextInput
            accessibilityLabel={gt`Add an optional note`}
            placeholder={gt`Add an optional note…`}
            value={note}
            onChangeText={setNote}
            multiline
            className="min-h-11 bg-grouped-card px-4 py-2.5 text-base text-foreground placeholder:text-foreground-muted"
          />
        </ListSection>

        <ListSection title={gt`Quote in`}>
          {props.onQueueAnnotation ? (
            <ListActionRow
              icon="list.bullet.indent"
              label={gt`Queue tweak`}
              description={gt`Add to this skill's review queue`}
              onPress={() => {
                props.onQueueAnnotation?.(note);
                props.onClose();
              }}
            />
          ) : null}
          {sourceThread ? (
            <ListActionRow
              icon="arrow.uturn.backward"
              label={sourceThread.title || gt`Untitled thread`}
              description={gt`Current thread`}
              onPress={() => props.onQuoteInThread(sourceThread.id, threadQuote(false))}
            />
          ) : null}
          {props.canQuoteInNewThread ? (
            <ListActionRow
              icon="square.and.pencil"
              label={gt`New thread`}
              description={gt`Start a new thread with this quote`}
              onPress={() => props.onQuoteInNewThread(threadQuote(true))}
            />
          ) : null}
          <ListActionRow
            icon="doc.on.doc"
            label={gt`Copy quote`}
            onPress={() => {
              void copyTextWithHaptic(buildSkillCopyQuote({ text: citation.text, note }));
              props.onClose();
            }}
          />
        </ListSection>
      </ScrollView>
    </Sheet>
  );
}
